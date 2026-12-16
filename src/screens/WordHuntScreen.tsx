// ─── Word Hunt (Global 3.0) ──────────────────────────────────────────────────
//
// A word search over the app's own vocabulary, in English or Turkish.  No
// timer, no XP: game points stay in this screen, and finding a word never
// marks it learned.  Meanings are optional (tap a found word); "Add to my
// words" is the only write to the app state and goes through ADD_CUSTOM_WORD.
// The game is saved under its own AsyncStorage keys (games/wordhunt/storage).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  PanResponder,
  Animated,
  AccessibilityInfo,
  ActivityIndicator,
  useWindowDimensions,
  GestureResponderEvent,
  Platform,
  Settings,
} from 'react-native';
import type { HostInstance, ScrollViewInstance } from 'react-native';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/Button';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { getLocalWords, normalizeWordKey } from '../services/vocabularyService';
import { getTheme, spacing, radius, typography, minTouch, motion, elevation, Theme } from '../utils/theme';
import { hapticLight, hapticMedium, hapticSelection, hapticSuccess } from '../utils/haptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import {
  Cell, COMBO_WINDOW_MS, GameLang, MAX_LEVEL, WordHuntSave,
  generate, lineCells, matchLine, wordPoints,
} from '../games/wordhunt/engine';
import { buildPack, collectionStatus, HuntEntry } from '../games/wordhunt/pack';
import { loadGame, saveGame, loadLang, saveLang } from '../games/wordhunt/storage';
import { STRINGS, pickUiLang } from '../games/wordhunt/strings';

const vocabulary = getLocalWords();
/** The user's preferred languages.  iOS keeps them in AppleLanguages; Intl
 *  there is clamped to the app's only localization (en). */
function deviceLangs(): string[] | undefined {
  try {
    if (Platform.OS === 'ios') {
      const v = Settings.get('AppleLanguages');
      if (Array.isArray(v)) return v;
    }
    return [Intl.DateTimeFormat().resolvedOptions().locale];
  } catch {
    return undefined;
  }
}
const UI = STRINGS[pickUiLang(deviceLangs())];
const FAMILIES = ['iris', 'sky', 'apricot', 'blackberry', 'seaGreen'] as const;
/** Collection words per puzzle: enough to meet your own words, not every puzzle full of them. */
const PREFER_PER_PUZZLE = 2;

const sameCell = (a: Cell | null, b: Cell | null) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

function freshGame(lang: GameLang, level: number, custom: Word[]): WordHuntSave {
  const pk = buildPack(lang, level, vocabulary, custom);
  const mine = pk.prefer.slice();
  for (let i = mine.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mine[i], mine[j]] = [mine[j], mine[i]];
  }
  const prefer = mine.slice(0, PREFER_PER_PUZZLE);
  const pool = [...pk.pool, ...mine.slice(PREFER_PER_PUZZLE)];
  let puzzle = generate({ lang, level, seed: Math.floor(Math.random() * 2147483647), pool, prefer });
  for (let t = 0; t < 4 && puzzle.words.length < 3; t++) {
    puzzle = generate({ lang, level, seed: Math.floor(Math.random() * 2147483647), pool, prefer });
  }
  return { v: 1, puzzle, found: [], score: 0, startedAt: Date.now() };
}

interface Props { navigation: any }

export const WordHuntScreen: React.FC<Props> = ({ navigation }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const { width: windowWidth } = useWindowDimensions();

  const [lang, setLang] = useState<GameLang>('en');
  const [game, setGame] = useState<WordHuntSave | null>(null);
  const [sel, setSel] = useState<Cell[]>([]);
  const [pending, setPending] = useState<Cell | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [lastFound, setLastFound] = useState<string | null>(null);

  const gameRef = useRef<WordHuntSave | null>(null);
  gameRef.current = game;
  const loadSeq = useRef(0);
  const combo = useRef({ at: 0, n: 0 });
  const added = useRef(new Set<string>());
  const shake = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const pendingRef = useRef<Cell | null>(null);
  const setPend = (c: Cell | null) => { pendingRef.current = c; setPending(c); };

  // ── Load and save ──────────────────────────────────────────────────────────
  const openLang = async (l: GameLang) => {
    const seq = ++loadSeq.current;
    setSel([]); setPend(null); setOpen(null); setLastFound(null);
    const saved = await loadGame(l);
    if (seq !== loadSeq.current) return; // a later switch won
    setLang(l);
    setGame(saved ?? freshGame(l, 1, state.customWords));
  };

  useEffect(() => {
    loadLang().then(openLang);
    return () => { loadSeq.current++; Speech.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (game) saveGame(game); }, [game]);

  const switchLang = (l: GameLang) => {
    if (l === lang && game) return;
    hapticLight();
    setLang(l);
    setGame(null);
    saveLang(l);
    openLang(l);
  };

  // ── Grid geometry ──────────────────────────────────────────────────────────
  const n = game?.puzzle.size ?? 6;
  const gridSize = Math.min(windowWidth - spacing.md * 2, 440);
  const cellSize = gridSize / n;
  const gridRef = useRef<HostInstance>(null);
  // Opening a meaning panel grows the list below the grid; on a full grid
  // its buttons land under the fold.  Scroll to them once the content grows.
  const belowRef = useRef<ScrollViewInstance>(null);
  const revealPanel = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const measure = () => gridRef.current?.measureInWindow((x, y) => { origin.current = { x, y }; });
  // The grid can lay out while the push transition still slides it in; the
  // position measured then is off by the slide.  Measure again once it ends.
  useEffect(() => navigation.addListener('transitionEnd', measure), [navigation]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Selection → find ───────────────────────────────────────────────────────
  const commit = (cells: Cell[]) => {
    const g = gameRef.current;
    if (!g || cells.length < 2) return;
    const word = matchLine(g.puzzle, cells, g.found);
    if (!word) {
      hapticLight();
      AccessibilityInfo.announceForAccessibility(UI.announceMiss);
      if (!reduceMotion) {
        shake.setValue(0);
        Animated.sequence([
          Animated.timing(shake, { toValue: -6, duration: 40, useNativeDriver: true }),
          Animated.timing(shake, { toValue: 6, duration: 60, useNativeDriver: true }),
          Animated.timing(shake, { toValue: -3, duration: 50, useNativeDriver: true }),
          Animated.timing(shake, { toValue: 0, duration: 40, useNativeDriver: true }),
        ]).start();
      }
      return;
    }
    const now = Date.now();
    const n2 = now - combo.current.at <= COMBO_WINDOW_MS ? combo.current.n + 1 : 1;
    combo.current = { at: now, n: n2 };
    const found = [...g.found, word];
    const next: WordHuntSave = { ...g, found, score: g.score + wordPoints(word, n2) };
    gameRef.current = next; // a second release in the same frame sees this find
    setGame(next);
    setLastFound(word);
    const left = g.puzzle.words.length - found.length;
    if (left === 0) hapticSuccess(); else hapticMedium();
    AccessibilityInfo.announceForAccessibility(UI.announceFound(word, left));
    if (!reduceMotion) {
      pop.setValue(1);
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.14, duration: motion.fast, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, ...motion.press, useNativeDriver: true }),
      ]).start();
    }
  };

  /** Tap mode (and VoiceOver): first tap picks the start, second the end. */
  const tap = (cell: Cell) => {
    const g = gameRef.current;
    if (!g) return;
    const prev = pendingRef.current;
    if (!prev) {
      hapticSelection();
      AccessibilityInfo.announceForAccessibility(UI.announceStart(g.puzzle.grid[cell[0]][cell[1]]));
      setPend(cell);
      return;
    }
    setPend(null);
    if (!sameCell(prev, cell)) commit(lineCells(prev, cell, g.puzzle.size));
  };

  // PanResponder is created once; it calls through `latest` for fresh state.
  const latest = useRef({ commit, tap });
  latest.current = { commit, tap };
  const drag = useRef({ start: null as Cell | null, line: [] as Cell[] });

  const rawCell = (e: GestureResponderEvent): Cell => {
    const size = gameRef.current?.puzzle.size ?? 6;
    const c = gridSize / size;
    return [Math.floor((e.nativeEvent.pageY - origin.current.y) / c), Math.floor((e.nativeEvent.pageX - origin.current.x) / c)];
  };
  const latestGeo = useRef(rawCell);
  latestGeo.current = rawCell;

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      const g = gameRef.current;
      const [r, c] = latestGeo.current(e);
      if (!g || r < 0 || c < 0 || r >= g.puzzle.size || c >= g.puzzle.size) { drag.current = { start: null, line: [] }; return; }
      drag.current = { start: [r, c], line: [[r, c]] };
      setSel([[r, c]]);
    },
    onPanResponderMove: e => {
      const g = gameRef.current, start = drag.current.start;
      if (!g || !start) return;
      const line = lineCells(start, latestGeo.current(e), g.puzzle.size);
      const prev = drag.current.line;
      if (line.length !== prev.length || !sameCell(line[line.length - 1], prev[prev.length - 1])) {
        drag.current.line = line;
        setSel(line);
        hapticSelection();
      }
    },
    onPanResponderRelease: () => {
      const { start, line } = drag.current;
      drag.current = { start: null, line: [] };
      setSel([]);
      if (!start) return;
      if (line.length < 2) latest.current.tap(start);
      else { setPend(null); latest.current.commit(line); }
    },
    onPanResponderTerminate: () => { drag.current = { start: null, line: [] }; setSel([]); },
  }), []);

  // ── Derived ────────────────────────────────────────────────────────────────
  const entries = useMemo<Record<string, HuntEntry>>(
    () => (game ? buildPack(game.puzzle.lang, game.puzzle.level, vocabulary, state.customWords).entries : {}),
    [game?.puzzle.lang, game?.puzzle.level, state.customWords], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cellFamily = useMemo(() => {
    const m: Record<string, number> = {};
    if (!game) return m;
    game.puzzle.words.forEach((w, i) => {
      if (game.found.includes(w.word)) for (const [r, c] of w.cells) m[`${r},${c}`] = i % FAMILIES.length;
    });
    return m;
  }, [game]);
  const lastCells = useMemo(() => {
    const w = game?.puzzle.words.find(x => x.word === lastFound);
    return new Set((w?.cells ?? []).map(([r, c]) => `${r},${c}`));
  }, [game, lastFound]);
  const selKeys = new Set(sel.map(([r, c]) => `${r},${c}`));
  if (pending) selKeys.add(`${pending[0]},${pending[1]}`);

  const done = !!game && game.puzzle.words.length > 0 && game.found.length === game.puzzle.words.length;

  const startNew = (level: number) => {
    hapticLight();
    Speech.stop();
    setSel([]); setPend(null); setOpen(null); setLastFound(null);
    combo.current = { at: 0, n: 0 };
    setGame(freshGame(lang, level, state.customWords));
  };

  // ── Meaning panel ──────────────────────────────────────────────────────────
  const entry = open ? entries[open] : undefined;
  const speak = (e: HuntEntry) => {
    hapticLight();
    Speech.stop();
    Speech.speak(lang === 'en' ? e.en : e.tr, { language: lang === 'en' ? 'en-US' : 'tr-TR', rate: 0.85 });
  };
  const addToCollection = (e: HuntEntry) => {
    const key = normalizeWordKey(e.en);
    if (added.current.has(key) || collectionStatus(e, state.customWords, state.wordProgress) !== 'add') return;
    added.current.add(key);
    const src = vocabulary.find(w => w.id === e.vocabId);
    const now = Date.now();
    dispatch({
      type: 'ADD_CUSTOM_WORD',
      word: {
        id: now,
        word: normalizeWordKey(src?.word ?? e.en),
        translation: (src?.translation ?? e.tr).trim(),
        example: e.example ?? '',
        exampleTr: e.exampleTr,
        level: e.level,
        source: 'custom',
        addedAt: now,
      },
    });
    hapticSuccess();
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const langToggle = (
    <View style={[styles.segment, { backgroundColor: theme.surfaceSecondary }]} accessibilityLabel={UI.langGroup}>
      {(['en', 'tr'] as const).map(l => {
        const on = l === lang;
        return (
          <TouchableOpacity
            key={l}
            onPress={() => switchLang(l)}
            style={[styles.segmentItem, on && { backgroundColor: theme.primaryFill }]}
            accessibilityRole="button"
            accessibilityLabel={l === 'en' ? UI.langEn : UI.langTr}
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.segmentText, { color: on ? theme.onPrimary : theme.textSecondary }]} maxFontSizeMultiplier={1.3}>
              {l.toUpperCase()}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      <ScreenHeader title={UI.title} theme={theme} onBack={() => navigation.goBack()} backLabel={UI.back} right={langToggle} />

      {!game ? (
        <View style={styles.loading}><ActivityIndicator color={theme.primary} /></View>
      ) : (
        <>
          <View style={styles.status}>
            <Text style={[styles.statusText, { color: theme.textSecondary }]}>
              {UI.level(game.puzzle.level)} · {UI.found(game.found.length, game.puzzle.words.length)}
            </Text>
            <Text style={[styles.score, { color: theme.text }]} accessibilityLabel={UI.score(game.score)}>
              {UI.score(game.score)}
            </Text>
          </View>

          <Animated.View
            ref={gridRef}
            onLayout={measure}
            {...responder.panHandlers}
            onTouchStart={measure}
            style={[
              styles.grid,
              { width: gridSize, height: gridSize, backgroundColor: theme.surface, borderColor: theme.cardBorder },
              elevation(theme, 'sm'),
              { transform: [{ translateX: shake }] },
            ]}
          >
            {game.puzzle.grid.map((row, r) => (
              <View key={r} style={styles.row}>
                {row.map((ch, c) => {
                  const key = `${r},${c}`;
                  const fam = cellFamily[key];
                  const picked = selKeys.has(key);
                  const tone = fam !== undefined ? theme.family[FAMILIES[fam]] : null;
                  const bg = picked ? theme.primaryFill : tone ? tone.fill : 'transparent';
                  const ink = picked ? theme.onPrimary : tone ? tone.ink : theme.text;
                  const popping = lastCells.has(key);
                  return (
                    <Animated.View
                      key={key}
                      accessible
                      accessibilityRole="button"
                      accessibilityLabel={UI.cell(ch, r + 1, c + 1)}
                      accessibilityHint={pending ? UI.cellHintEnd : UI.cellHintStart}
                      accessibilityState={{ selected: picked }}
                      onAccessibilityTap={() => tap([r, c])}
                      style={[
                        styles.cell,
                        { width: cellSize, height: cellSize },
                        popping && { transform: [{ scale: pop }] },
                      ]}
                    >
                      <View style={[styles.cellFill, { backgroundColor: bg, borderRadius: cellSize * 0.28 }]}>
                        <Text
                          style={[styles.letter, { color: ink, fontSize: Math.round(cellSize * 0.46) }]}
                          maxFontSizeMultiplier={1}
                        >
                          {ch}
                        </Text>
                      </View>
                    </Animated.View>
                  );
                })}
              </View>
            ))}
          </Animated.View>

          <ScrollView
            ref={belowRef}
            style={styles.below}
            contentContainerStyle={styles.belowContent}
            onContentSizeChange={() => {
              if (!revealPanel.current) return;
              revealPanel.current = false;
              belowRef.current?.scrollToEnd({ animated: !reduceMotion });
            }}
          >
            {done ? (
              <View style={[styles.card, { backgroundColor: theme.surfaceRaised, borderColor: theme.surfaceRaisedBorder, marginTop: 0, marginBottom: spacing.md }, elevation(theme, 'md')]}>
                <Text style={[styles.doneTitle, { color: theme.text }]} accessibilityRole="header">{UI.doneTitle}</Text>
                <Text style={[styles.body, { color: theme.textSecondary }]}>{UI.doneBody(game.score)}</Text>
                <Button
                  title={UI.next}
                  theme={theme}
                  onPress={() => startNew(Math.min(game.puzzle.level + 1, MAX_LEVEL))}
                  icon={<Ionicons name="arrow-forward" size={18} color={theme.onPrimary} />}
                  style={{ marginTop: spacing.md }}
                />
              </View>
            ) : (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                {game.found.length === 0 ? UI.hint : UI.tapFound}
              </Text>
            )}

            <View style={styles.words}>
              {game.puzzle.words.map((w, i) => {
                const isFound = game.found.includes(w.word);
                const tone = theme.family[FAMILIES[i % FAMILIES.length]];
                if (!isFound) {
                  return (
                    <View key={w.word} style={[styles.chip, { backgroundColor: theme.surfaceSecondary }]} accessible accessibilityLabel={UI.wordTodo(w.word)}>
                      <Text style={[styles.chipText, { color: theme.text }]}>{w.word}</Text>
                    </View>
                  );
                }
                const isOpen = open === w.word;
                return (
                  <TouchableOpacity
                    key={w.word}
                    onPress={() => { hapticLight(); revealPanel.current = !isOpen; setOpen(isOpen ? null : w.word); }}
                    style={[styles.chip, { backgroundColor: tone.fill, borderColor: isOpen ? tone.ink : tone.fill }]}
                    accessibilityRole="button"
                    accessibilityLabel={UI.wordDone(w.word)}
                    accessibilityState={{ expanded: isOpen }}
                  >
                    <Ionicons name="checkmark-circle" size={16} color={tone.ink} />
                    <Text style={[styles.chipText, { color: tone.ink }]}>{w.word}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {open && (
              <MeaningPanel
                theme={theme}
                lang={lang}
                word={open}
                entry={entry}
                status={entry ? collectionStatus(entry, state.customWords, state.wordProgress) : 'mine'}
                onListen={speak}
                onAdd={addToCollection}
                onClose={() => setOpen(null)}
              />
            )}

            {!done && (
              <Button
                title={UI.newPuzzle}
                variant="ghost"
                theme={theme}
                onPress={() => startNew(game.puzzle.level)}
                icon={<Ionicons name="refresh" size={18} color={theme.primary} />}
                style={{ marginTop: spacing.md }}
              />
            )}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
};

const MeaningPanel: React.FC<{
  theme: Theme; lang: GameLang; word: string; entry?: HuntEntry; status: 'mine' | 'studying' | 'add';
  onListen: (e: HuntEntry) => void; onAdd: (e: HuntEntry) => void; onClose: () => void;
}> = ({ theme, lang, word, entry, status, onListen, onAdd, onClose }) => {
  const inMine = status !== 'add';
  const headword = entry ? (lang === 'en' ? entry.en : entry.tr) : word.toLowerCase();
  const meaning = entry ? (lang === 'en' ? entry.tr : entry.en) : null;
  const example = entry ? (lang === 'en' ? entry.example : entry.exampleTr) : undefined;
  return (
    <View style={[styles.card, { backgroundColor: theme.surfaceRaised, borderColor: theme.surfaceRaisedBorder }, elevation(theme, 'sm')]}>
      <View style={styles.panelTop}>
        <Text style={[styles.headword, { color: theme.text }]} accessibilityRole="header">{headword}</Text>
        <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel={UI.close}>
          <Ionicons name="close" size={22} color={theme.textSecondary} />
        </TouchableOpacity>
      </View>
      {meaning ? (
        <Text style={[styles.body, { color: theme.text }]}>
          <Text style={{ color: theme.textSecondary }}>{UI.meaningIn[lang === 'en' ? 'tr' : 'en']}: </Text>
          {meaning}
        </Text>
      ) : null}
      {example ? <Text style={[styles.example, { color: theme.textSecondary }]}>{example}</Text> : null}
      {entry && (
        <View style={styles.actions}>
          <Button
            title={UI.listen}
            variant="outline"
            size="sm"
            theme={theme}
            onPress={() => onListen(entry)}
            icon={<Ionicons name="volume-high" size={16} color={theme.primary} />}
          />
          <Button
            title={status === 'mine' ? UI.added : status === 'studying' ? UI.studying : UI.add}
            variant={inMine ? 'ghost' : 'secondary'}
            size="sm"
            theme={theme}
            disabled={inMine}
            onPress={() => onAdd(entry)}
            icon={<Ionicons name={status === 'mine' ? 'bookmark' : status === 'studying' ? 'school-outline' : 'bookmark-outline'} size={16} color={theme.primary} />}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', borderRadius: radius.full, padding: 2 },
  segmentItem: { minWidth: minTouch, minHeight: minTouch - 4, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  segmentText: { ...typography.label, letterSpacing: 0.6 },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  statusText: { ...typography.caption },
  score: { ...typography.h4, fontVariant: ['tabular-nums'] },
  grid: { alignSelf: 'center', borderRadius: radius.lg, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  cell: { padding: 2 },
  cellFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: 'Inter_700Bold', fontWeight: '700' },
  below: { flex: 1 },
  belowContent: { padding: spacing.md, paddingBottom: spacing.xl },
  hint: { ...typography.caption, textAlign: 'center', marginBottom: spacing.md },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: minTouch,
    paddingHorizontal: spacing.md, borderRadius: radius.full, borderWidth: 1.5, borderColor: 'transparent',
  },
  chipText: { ...typography.bodyBold, letterSpacing: 0.8 },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, marginTop: spacing.md },
  doneTitle: { ...typography.h3 },
  body: { ...typography.body, marginTop: spacing.xs },
  example: { ...typography.body, fontStyle: 'italic', marginTop: spacing.sm },
  panelTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headword: { ...typography.h3, flex: 1 },
  close: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center', marginRight: -spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
});
