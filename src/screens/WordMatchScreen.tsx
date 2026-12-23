/**
 * Word Match (WordSwipe Global, Phase 1) — match English words to meanings.
 *
 * The rules live in games/wordmatch/engine.ts (pure, tested); this screen
 * only draws them.  Cards never move or leave: a matched pair stays in place
 * with a check mark, so the next tap never lands on a card that slid under
 * the finger.  A wrong pair costs nothing but a mistake count.
 *
 * A round writes only its own record (games/wordmatch/storage.ts): no lesson
 * XP, no SRS progress — matching a word once does not mean it is learned.
 * A finished round is a study day (streak, Phase 1.1) and, on leaving, ends
 * the first session.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, SafeAreaView, ScrollView, type ScrollViewInstance, StyleSheet, Text,
  TouchableOpacity, useWindowDimensions, View,
} from 'react-native';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { useVocabulary } from '../hooks/useVocabulary';
import { customWordsIn } from '../utils/meaningVocab';
import { Button } from '../components/Button';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useTextWidths, useRevealAfterMeasure } from '../hooks/useTextWidths';
import { matchBoardFit, MATCH_TILE } from '../utils/textFit';
import { getTheme, spacing, radius, typography, minTouch, motion, elevation, type Theme } from '../utils/theme';
import { hapticLight, hapticError } from '../utils/haptics';
import { SoundService } from '../utils/sound';
import { getUiLang, t, toUiUpper, tUpper } from '../i18n/strings';
import { LANGUAGE_NAMES } from '../i18n/languages';
import {
  buildRound, initMatch, tap, pairsForRound, recordRound, EMPTY_RECORD,
  type MatchRecord, type MatchState, type Side,
} from '../games/wordmatch/engine';
import { loadRecord, saveRecord } from '../games/wordmatch/storage';
import { matchExitEndsFirstSession } from '../utils/adPolicy';

interface Props {
  navigation: any;
  route?: { params?: { source?: 'mine' } };
}

type CardStatus = 'idle' | 'selected' | 'matched' | 'wrong';

/** Pairs the screen can show legibly: large text or a short phone gets fewer. */
function screenCap(height: number, fontScale: number): number {
  if (fontScale >= 1.35 || height < 640) return 4;
  if (fontScale >= 1.15 || height < 760) return 5;
  return 6;
}

const newSeed = () => (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;

export const WordMatchScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const { height, fontScale } = useWindowDimensions();
  const mine = route?.params?.source === 'mine';
  const { meaningLang, vocabulary } = useVocabulary();

  // One meaning language per round: the user's words in it, or the
  // built-in words of the level.
  const myWords = customWordsIn(state.customWords, meaningLang);
  const pool = mine
    ? myWords
    : vocabulary.filter(w => w.level === (state.level ?? 'easy'));
  const meaningName = meaningLang ? LANGUAGE_NAMES[getUiLang()][meaningLang] : '';

  const [record, setRecord] = useState<MatchRecord | null>(null);
  const [game, setGame] = useState<MatchState | null>(null);
  const [empty, setEmpty] = useState(false);
  const [roundId, setRoundId] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; kind: 'wrong' | 'correct' } | null>(null);
  const [wrong, setWrong] = useState<{ left: number; right: number; token: number } | null>(null);
  // The authoritative game state for taps: two taps in one frame both see
  // the latest state, so a pair can never be matched (or counted) twice.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const gameRef = useRef<MatchState | null>(null);
  const recordedRef = useRef<string | null>(null);
  // Rounds finished in this visit: leaving after one ends the first session.
  const roundsDoneRef = useRef(0);
  const lastIdsRef = useRef<number[]>([]);

  const startRound = useCallback((rec: MatchRecord) => {
    const seed = newSeed();
    const round = buildRound(pool, {
      size: pairsForRound(rec.roundsCompleted, screenCap(height, fontScale)),
      seed,
      avoid: lastIdsRef.current,
    });
    setFeedback(null);
    setWrong(null);
    if (!round) {
      gameRef.current = null;
      setGame(null);
      setEmpty(true);
      return;
    }
    lastIdsRef.current = round.left;
    const g = initMatch(round);
    gameRef.current = g;
    setGame(g);
    setEmpty(false);
    setRoundId(`${seed}`);
  // pool is derived from state each render; the round is built on demand only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, fontScale, mine, state.level, state.customWords, meaningLang]);

  useEffect(() => {
    let live = true;
    loadRecord().then(rec => {
      if (!live) return;
      setRecord(rec);
      startRound(rec);
    });
    return () => {
      live = false;
      Speech.stop();
      if (matchExitEndsFirstSession(roundsDoneRef.current)) dispatch({ type: 'COMPLETE_FIRST_SESSION' });
    };
  // Only on open: a new round is the user's choice afterwards.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const termOf = (id: number) => game?.round.pairs.find(p => p.id === id);

  const handleTap = (side: Side, id: number) => {
    const current = gameRef.current;
    if (!current) return;
    if (current.matched.includes(id)) {
      // A matched English word can still be heard.
      if (side === 'left') {
        const p = current.round.pairs.find(x => x.id === id);
        if (p) { Speech.stop(); Speech.speak(p.term, { language: 'en-US', rate: 0.85 }); }
      }
      return;
    }
    const res = tap(current, side, id);
    if (res.state === current) return;
    gameRef.current = res.state;
    setGame(res.state);

    if (res.outcome === 'match') {
      hapticLight();
      SoundService.playCorrect();
      const p = res.state.round.pairs.find(x => x.id === id)!;
      const text = t('match.correct', { term: p.term, meaning: p.meaning });
      setFeedback({ text, kind: 'correct' });
      setWrong(null);
      AccessibilityInfo.announceForAccessibility(text);
      if (res.state.completed) finishRound(res.state);
    } else if (res.outcome === 'mismatch' && res.wrong) {
      hapticError();
      SoundService.playWrong();
      const text = t('match.wrong');
      setFeedback({ text, kind: 'wrong' });
      setWrong({ ...res.wrong, token: Date.now() });
      AccessibilityInfo.announceForAccessibility(text);
    } else {
      setWrong(null);
    }
  };

  const finishRound = (g: MatchState) => {
    // One record per round, whatever re-renders or repeated taps follow.
    if (recordedRef.current === roundId) return;
    recordedRef.current = roundId;
    roundsDoneRef.current += 1;
    // A finished round is a study day (utils/studyActivity) — once per day.
    dispatch({ type: 'UPDATE_STREAK' });
    SoundService.playComplete();
    setRecord(prev => {
      const next = recordRound(prev ?? EMPTY_RECORD, { roundId, pairs: g.round.pairs.length, mistakes: g.mistakes });
      if (next !== prev) saveRecord(next);
      return next;
    });
  };

  const statusOf = (side: Side, id: number): CardStatus => {
    if (!game) return 'idle';
    if (game.matched.includes(id)) return 'matched';
    if (wrong && (side === 'left' ? wrong.left : wrong.right) === id) return 'wrong';
    if (game.selected && game.selected.side === side && game.selected.id === id) return 'selected';
    return 'idle';
  };

  const close = () => { Speech.stop(); navigation.goBack(); };

  // One text size for the whole board, both columns (utils/textFit): sized
  // tile by tile, a long German word left its column much smaller than the
  // English one, and a phrase's long word broke mid-word.
  const termLabels = game ? game.round.pairs.map(p => p.term) : [];
  const meaningLabels = game ? game.round.pairs.map(p => p.meaning) : [];
  const termWidths = useTextWidths(termLabels, styles.termText, { maxFontSizeMultiplier: MATCH_TILE.maxScale });
  const meaningWidths = useTextWidths(meaningLabels, styles.meaningText, { maxFontSizeMultiplier: MATCH_TILE.maxScale });
  const [boardWidth, setBoardWidth] = useState(0);
  const measuredTerms = termWidths.measured(termLabels);
  const measuredMeanings = meaningWidths.measured(meaningLabels);
  const boardReady = !!game && measuredTerms !== null && measuredMeanings !== null && boardWidth > 0;
  const boardVisible = useRevealAfterMeasure(boardReady, roundId, !!game);
  const boardFit = boardReady
    ? matchBoardFit([...measuredTerms!, ...measuredMeanings!], boardWidth, fontScale)
    : { scale: 1, layout: 0, fits: true };
  const tileLayout = MATCH_TILE.layouts[boardFit.layout];

  const header = (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={close}
        style={styles.closeBtn}
        accessibilityRole="button"
        accessibilityLabel={t('match.closeA11y')}
      >
        <Ionicons name="close" size={24} color={theme.textSecondary} />
      </TouchableOpacity>
      <View style={styles.headerText}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]} maxFontSizeMultiplier={1.4}>
          {t('match.title')}
        </Text>
        {mine ? (
          <Text style={[styles.sourceTag, { color: theme.family.apricot.ink }]} maxFontSizeMultiplier={1.4}>
            {t('match.source.mine')}
          </Text>
        ) : null}
      </View>
      <View style={styles.closeBtn} />
    </View>
  );

  if (empty) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
        {header}
        <View style={styles.emptyBox}>
          <Ionicons name="albums-outline" size={44} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text accessibilityRole="header" style={[styles.emptyTitle, { color: theme.text }]}>{t('match.empty')}</Text>
          <Text style={[styles.emptyBody, { color: theme.textSecondary }]}>
            {!mine ? t('match.emptyGeneral')
              : myWords.length < state.customWords.length ? t('match.emptyMineLang', { lang: meaningName })
              : t('match.emptyMine')}
          </Text>
          <Button title={t('match.home')} onPress={close} theme={theme} variant="outline" style={styles.fullBtn} />
        </View>
      </SafeAreaView>
    );
  }

  if (!game || !record) {
    return <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>{header}</SafeAreaView>;
  }

  const total = game.round.pairs.length;
  const done = game.matched.length;

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      {header}
      <View style={styles.statusRow}>
        <Text
          style={[styles.statusText, { color: theme.text }]}
          accessibilityLabel={`${t('match.progress', { done, total })}, ${t('match.mistakes', { n: game.mistakes })}`}
          maxFontSizeMultiplier={1.5}
        >
          {t('match.progress', { done, total })}
        </Text>
        <Text style={[styles.statusText, { color: theme.textSecondary }]} importantForAccessibility="no" accessibilityElementsHidden maxFontSizeMultiplier={1.5}>
          {t('match.mistakes', { n: game.mistakes })}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: theme.surfaceSecondary }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={[styles.trackFill, { width: `${(done / total) * 100}%`, backgroundColor: theme.family.apricot.ink }]} />
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        onContentSizeChange={() => { if (game.completed) scrollRef.current?.scrollToEnd({ animated: !reduceMotion }); }}
      >
        {!game.completed ? (
          <Text style={[styles.howTo, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.6}>
            {t('match.howTo')}
          </Text>
        ) : null}

        <View
          // Held invisible until the round's labels are measured, so the
          // tiles never visibly change size.
          style={[styles.columns, { gap: tileLayout.gap, opacity: boardVisible ? 1 : 0 }]}
          onLayout={e => setBoardWidth(e.nativeEvent.layout.width)}
        >
          {(['left', 'right'] as Side[]).map(side => (
            <View key={side} style={styles.column}>
              <Text style={[styles.colHead, { color: theme.textTertiary }]} importantForAccessibility="no" accessibilityElementsHidden maxFontSizeMultiplier={1.4} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {side === 'left' ? tUpper('match.left') : toUiUpper(meaningName)}
              </Text>
              {(side === 'left' ? game.round.left : game.round.right).map(id => {
                const p = termOf(id)!;
                return (
                  <MatchCard
                    key={`${roundId}-${side}-${id}`}
                    label={side === 'left' ? p.term : p.meaning}
                    side={side}
                    status={statusOf(side, id)}
                    wrongToken={wrong?.token ?? 0}
                    onPress={() => handleTap(side, id)}
                    theme={theme}
                    reduceMotion={reduceMotion}
                    textScale={boardFit.scale}
                    padding={tileLayout.pad}
                  />
                );
              })}
            </View>
          ))}
        </View>

        <View accessibilityLiveRegion="polite" style={styles.feedbackSlot}>
          {feedback && !game.completed ? (
            <View style={styles.feedbackRow}>
              <Ionicons
                name={feedback.kind === 'correct' ? 'checkmark-circle' : 'close-circle'}
                size={18}
                color={feedback.kind === 'correct' ? theme.correct : theme.incorrect}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text style={[styles.feedbackText, { color: feedback.kind === 'correct' ? theme.correct : theme.incorrect }]}>
                {feedback.text}
              </Text>
            </View>
          ) : null}
        </View>

        {game.completed ? (
          <View style={[styles.result, { backgroundColor: theme.surfaceRaised, borderColor: theme.surfaceRaisedBorder }, elevation(theme, 'md')]}>
            <Ionicons name={game.mistakes === 0 ? 'trophy' : 'checkmark-done-circle'} size={36} color={theme.family.apricot.ink} accessibilityElementsHidden importantForAccessibility="no" />
            <Text accessibilityRole="header" style={[styles.resultTitle, { color: theme.text }]}>
              {game.mistakes === 0 ? t('match.perfect') : t('match.done')}
            </Text>
            <Text style={[styles.resultLine, { color: theme.textSecondary }]}>{t('match.resultPairs', { n: total })}</Text>
            <Text style={[styles.resultLine, { color: theme.textSecondary }]}>{t('match.resultMistakes', { n: game.mistakes })}</Text>
            <Button title={t('match.next')} onPress={() => startRound(record)} theme={theme} size="lg" style={styles.fullBtn} />
            <Button title={t('match.home')} onPress={close} theme={theme} variant="ghost" style={styles.fullBtn} />
          </View>
        ) : null}
      </ScrollView>
      {termWidths.measurer}
      {meaningWidths.measurer}
    </SafeAreaView>
  );
};

// ─── One card ────────────────────────────────────────────────────────────────

const MatchCard: React.FC<{
  label: string;
  side: Side;
  status: CardStatus;
  wrongToken: number;
  onPress: () => void;
  theme: Theme;
  reduceMotion: boolean;
  /** The board's shared text scale and tile padding (utils/textFit matchBoardFit). */
  textScale: number;
  padding: number;
}> = ({ label, side, status, wrongToken, onPress, theme, reduceMotion, textScale, padding }) => {
  const shake = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (status !== 'wrong' || reduceMotion) return;
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -1, duration: 70, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0.6, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  }, [status, wrongToken, reduceMotion, shake]);

  useEffect(() => {
    if (status !== 'matched' || reduceMotion) return;
    pop.setValue(1);
    Animated.sequence([
      Animated.timing(pop, { toValue: 1.05, duration: motion.fast, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pop, { toValue: 1, duration: motion.base, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [status, reduceMotion, pop]);

  const accent = theme.family.apricot;
  const look = {
    idle: { bg: theme.surfaceRaised, border: theme.surfaceRaisedBorder, ink: theme.text, width: 1 },
    selected: { bg: accent.fill, border: accent.ink, ink: theme.text, width: 2 },
    matched: { bg: theme.correctLight, border: theme.correct, ink: theme.correct, width: 1 },
    wrong: { bg: theme.incorrectLight, border: theme.incorrect, ink: theme.text, width: 2 },
  }[status];
  const icon = status === 'matched' ? 'checkmark-circle' : status === 'wrong' ? 'close-circle' : null;
  const stateWord = status === 'matched' ? `, ${t('match.matchedA11y')}` : '';

  return (
    <Animated.View style={{ transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-6, 6] }) }, { scale: pop }] }}>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.8}
        style={[
          styles.card,
          { paddingHorizontal: padding, backgroundColor: look.bg, borderColor: look.border, borderWidth: look.width },
          status === 'idle' ? elevation(theme, 'sm') : null,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${label}${stateWord}`}
        accessibilityHint={status === 'matched' && side === 'left' ? t('match.listen', { term: label }) : undefined}
        accessibilityState={{ selected: status === 'selected' }}
      >
        {/* The board's shared size fits its widest word (de "Fremdenfeindlichkeit")
            on one line; a phrase wraps between its words. */}
        <Text
          style={[
            side === 'left' ? styles.termText : styles.meaningText,
            { color: look.ink, fontSize: MATCH_TILE.fontSize * textScale, lineHeight: typography.body.lineHeight * textScale },
          ]}
          maxFontSizeMultiplier={MATCH_TILE.maxScale}
        >
          {label}
        </Text>
        {icon ? (
          <Ionicons
            name={icon}
            size={18}
            color={status === 'matched' ? theme.correct : theme.incorrect}
            style={styles.cardIcon}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        ) : null}
      </TouchableOpacity>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingTop: spacing.sm },
  closeBtn: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, alignItems: 'center' },
  title: { ...typography.h3 },
  sourceTag: { ...typography.caption, fontWeight: '600' },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  statusText: { ...typography.caption, fontWeight: '600' },
  track: { height: 6, borderRadius: radius.full, marginHorizontal: spacing.lg, marginTop: spacing.xs, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: radius.full },
  scroll: { padding: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  howTo: { ...typography.body, textAlign: 'center', marginBottom: spacing.md },
  columns: { flexDirection: 'row' },
  column: { flex: 1, gap: spacing.sm },
  colHead: { ...typography.label, letterSpacing: 0.6, textAlign: 'center' },
  card: {
    minHeight: 60,
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  termText: { ...typography.bodyBold, textAlign: 'center' },
  meaningText: { ...typography.body, textAlign: 'center' },
  cardIcon: { position: 'absolute', top: 4, right: 4 },
  feedbackSlot: { minHeight: 44, justifyContent: 'center', marginTop: spacing.md },
  feedbackRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  feedbackText: { ...typography.body, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  result: { alignItems: 'center', borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.xs },
  resultTitle: { ...typography.h2, marginTop: spacing.xs },
  resultLine: { ...typography.body },
  fullBtn: { alignSelf: 'stretch', marginTop: spacing.sm },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  emptyTitle: { ...typography.h3, textAlign: 'center' },
  emptyBody: { ...typography.body, textAlign: 'center' },
});
