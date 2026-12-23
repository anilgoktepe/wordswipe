import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  Animated,
  Platform,
  Modal,
  BackHandler,
  Dimensions,
  ScrollView,
  AccessibilityInfo,
  useWindowDimensions,
  type LayoutRectangle,
  type ScrollViewInstance,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { vocabularyFor } from '../utils/meaningVocab';
import { LANGUAGE_NAMES, langBadge, wordMeaningLang } from '../i18n/languages';
import { getUiLang, t } from '../i18n/strings';
import { generateQuiz, chooseDirection, scheduleReask, isPlayableQuestion, playableQuestions, QuizQuestion, QuizDirection } from '../utils/quizGenerator';
import { computeAnswerXp, wrongAnswerStreak, tallyAnswer, EMPTY_TALLY, type QuizTally } from '../utils/quizScoring';
import {
  correctAnswerFeedback, xpPopupAnchor, hintFitsAbove, createAnswerAdvance, ANSWER_ADVANCE_MS, wrongAnswerAnnouncement,
} from '../utils/quizFeedback';
import { getTheme, toneColors, spacing, radius, typography, elevation, minTouch, motion } from '../utils/theme';
import { SoundService } from '../utils/sound';
import { markLessonFinished } from '../utils/goalFeedback';
import { dayString } from '../utils/srs';
import { XPPopup, XPPopupHandle } from '../components/XPPopup';
import { ProgressBar } from '../components/ProgressBar';
import { Notice } from '../components/Notice';
import { Button } from '../components/Button';
import { ModalScroll } from '../components/ModalScroll';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useTextWidths, useRevealAfterMeasure } from '../hooks/useTextWidths';
import { quizOptionFit, QUIZ_OPTION, DIALOG_MAX_SCALE } from '../utils/textFit';
import {
  lessonEarnsStreakBonus, isSavedLessonKind, restoreQuestions, toStoredQuestion,
  type LessonKind, type LessonQuizState,
} from '../utils/activeLesson';
import type { SessionFocus } from '../utils/adPolicy';

// Haptics helper — only fires on native
function haptic(type: 'success' | 'error' | 'light') {
  if (Platform.OS === 'web') return;
  try {
    if (type === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (type === 'error') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch (_) {}
}

interface Props {
  navigation: any;
  route?: { params?: { selfRatings?: Record<number, 'know' | 'dont_know'>; source?: 'lesson' | 'review' | 'difficult' | 'myWords' | 'practice'; kind?: LessonKind; focus?: SessionFocus } };
}

export const QuizScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const selfRatings = route?.params?.selfRatings ?? {};

  // A lesson started from Home is saved: its quiz resumes where it stopped
  // after the user leaves or the app is killed (A10, utils/activeLesson.ts).
  // Each answer saves its snapshot from the same handler as its XP / SRS
  // actions, so a restart never sees one without the other.
  const lessonKind = route?.params?.kind;
  const [lessonId] = useState(() =>
    route?.params?.source === 'lesson' && isSavedLessonKind(lessonKind) && state.activeLesson?.kind === lessonKind
      ? state.activeLesson.id : null);
  const [restored] = useState(() => {
    const saved = lessonId ? state.activeLesson?.quiz : null;
    if (!saved) return null;
    const byId = new Map(state.sessionWords.map(w => [w.id, w]));
    return { ...restoreQuestions(saved, byId), tally: saved.tally, streak: saved.streak, xpBefore: saved.xpBefore };
  });
  const saveLesson = (patch: Partial<LessonQuizState>) => {
    if (lessonId) dispatch({ type: 'LESSON_QUIZ_PROGRESS', id: lessonId, patch });
  };

  const [questions, setQuestions] = useState<QuizQuestion[]>(() => restored?.questions ?? []);
  // Set when a new session has no playable question (never for a restored lesson).
  const [unavailable, setUnavailable] = useState(false);
  const [currentQ, setCurrentQ] = useState(() => restored?.currentQ ?? 0);
  // Fix 3: track which wrong indices have been tried per question
  const [wrongIndices, setWrongIndices] = useState<number[]>(() => restored?.tried ?? []);
  const [isAnsweredCorrectly, setIsAnsweredCorrectly] = useState(false);
  // The session score.  The ref is the truth, updated in tap order; the
  // state only mirrors it for the header.  finishQuiz runs in a timeout and
  // reads the ref — a closure over state could hold the counts from before a
  // wrong tap that landed in the same render (stale "0 yanlış" on Results).
  const [tally, setTally] = useState<QuizTally>(() => restored?.tally ?? EMPTY_TALLY);
  const tallyRef = useRef<QuizTally>(restored?.tally ?? EMPTY_TALLY);
  const commitTally = (next: QuizTally) => {
    tallyRef.current = next;
    setTally(next);
  };
  // Same for the question list: a re-ask scheduled by a wrong tap must be
  // seen by the "was that the last question?" check in the same render.
  const questionsRef = useRef<QuizQuestion[]>(restored?.questions ?? []);
  const replaceQuestions = (next: QuizQuestion[]) => {
    questionsRef.current = next;
    setQuestions(next);
  };
  // Results shows the XP this quiz actually earned (the reducer pays a word
  // once per day), not the lifetime total.
  const xpBeforeRef = useRef(restored?.xpBefore ?? state.xp);
  const [streak, setStreak] = useState(() => restored?.streak ?? 0);
  const [showExitModal, setShowExitModal] = useState(false);
  // The 700 ms step after a correct answer.  The answer is saved at the tap,
  // so the step only moves the screen on: paused while the exit dialog is
  // open, dropped on exit and unmount (utils/quizFeedback createAnswerAdvance).
  const [advance] = useState(() => createAnswerAdvance(ANSWER_ADVANCE_MS));
  useEffect(() => () => advance.cancel(), []);
  // Paused in the same tap that opens the dialog: an effect would leave one
  // frame in which a due step could still navigate under the opening dialog.
  const openExitModal = () => {
    advance.pause();
    setShowExitModal(true);
  };
  useEffect(() => {
    if (!showExitModal) advance.resume();
  }, [showExitModal]);
  const shakeAnim  = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(1)).current;  // ✓ on the correct option
  const streakPulse = useRef(new Animated.Value(1)).current; // Kor pill at 3 / 5 / 10
  const flashAnim  = useRef(new Animated.Value(0)).current;  // green overlay flash
  const xpPopupRef = useRef<XPPopupHandle>(null);
  // Each option's frame in the options container (onLayout).  The "+N XP"
  // bubble renders in that container, so the frame is its anchor as is.
  const optionFrames = useRef<(LayoutRectangle | undefined)[]>([]);
  // The wrong-answer hint goes above the options only if it fits in the free
  // gap there (both measured with onLayout); otherwise below them.
  const [hintHeight, setHintHeight] = useState(0);
  const [hintRoom, setHintRoom] = useState(NaN);

  // A1: only a new-word lesson earns the streak bonus — not a redo session.
  const streakBonusEnabled = route?.params?.source === 'lesson' && lessonEarnsStreakBonus(lessonKind);

  const confirmExit = () => {
    advance.cancel();
    setShowExitModal(false);
    // Back to the one Main, on the tab the quiz was started from (My Words or
    // Home): replace would leave a second Main on the stack.
    navigation.popTo('Main');
  };

  // Distractors come from the user's level; the whole built-in vocabulary is
  // only a fallback when the level cannot supply three safe same-POS options.
  // Both in the session's own meaning language (a session never mixes them;
  // a resumed lesson keeps the language it started in).
  const sessionLang = wordMeaningLang(state.sessionWords[0] ?? {}) ?? 'tr';
  const questionsFor = (words: Word[], directionFor: (w: Word) => QuizDirection) => {
    const level = state.level ?? words[0].level;
    const langPool = vocabularyFor(sessionLang);
    return generateQuiz(words, level, langPool.filter(w => w.level === level), { directionFor, fallbackPool: langPool });
  };

  useEffect(() => {
    if (restored) {
      // Every saved question was already answered: the quiz is over.
      if (restored.done) finishQuiz(tallyRef.current);
      return;
    }
    const words = state.sessionWords;
    // Recognition (EN→TR) first; TR→EN once the word has been recognised.
    const qs = words.length > 0 && state.level
      ? playableQuestions(questionsFor(words, w => chooseDirection(state.wordProgress[w.id])))
      : [];
    if (qs.length === 0) {
      setUnavailable(true);
      // Home would resume this saved lesson into the same dead end.  Only when
      // it had words: an empty session is not proof the lesson is unplayable.
      if (lessonId && words.length > 0) dispatch({ type: 'DISCARD_LESSON', id: lessonId });
    } else {
      replaceQuestions(qs);
      if (lessonId) {
        dispatch({
          type: 'LESSON_QUIZ_START',
          id: lessonId,
          quiz: {
            questions: qs.map(toStoredQuestion), currentQ: 0, tried: [], answered: false,
            tally: EMPTY_TALLY, streak: 0, xpBefore: xpBeforeRef.current,
          },
        });
      }
    }
  }, []);

  // Hardware back button — show modal instead of immediate exit (nothing to
  // lose, and no dialog rendered, when the quiz could not be prepared)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (unavailable) return false;
      openExitModal();
      return true;
    });
    return () => sub.remove();
  }, [unavailable]);

  // iOS gesture / React Navigation back — intercept before screen pops
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e: any) => {
      if (unavailable || e.data.action.type !== 'GO_BACK') return;
      e.preventDefault();
      openExitModal();
    });
    return unsub;
  }, [navigation, unavailable]);

  // At the largest text sizes the question and four options do not fit on an
  // iPhone SE, so the body scrolls; each new question starts at the top.
  const bodyScrollRef = useRef<ScrollViewInstance>(null);

  // Reset per-question state when question advances.  The first run is the
  // mount: a resumed question keeps its wrong taps.
  const firstQuestionRef = useRef(true);
  useEffect(() => {
    if (firstQuestionRef.current) {
      firstQuestionRef.current = false;
      return;
    }
    setWrongIndices([]);
    setIsAnsweredCorrectly(false);
    // The bubble belongs to the question that earned it.
    xpPopupRef.current?.hide();
    bodyScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [currentQ]);

  /** Two short 6 pt swings (~200 ms): noticeable, not shaming. */
  const shake = () => {
    if (reduceMotion) return;
    Animated.sequence([6, -6, 6, -6, 0].map(toValue =>
      Animated.timing(shakeAnim, { toValue, duration: 40, useNativeDriver: true }))).start();
  };

  /** The ✓ on the correct option grows in (0.6 → 1). */
  const popCheck = () => {
    if (reduceMotion) { checkScale.setValue(1); return; }
    checkScale.setValue(0.6);
    Animated.spring(checkScale, { toValue: 1, useNativeDriver: true, ...motion.press }).start();
  };

  /** Kor streak pill at a milestone: 1 → 1.15 → 1. */
  const pulseStreak = () => {
    if (reduceMotion) return;
    Animated.sequence([
      Animated.timing(streakPulse, { toValue: 1.15, duration: motion.base / 2, useNativeDriver: true }),
      Animated.timing(streakPulse, { toValue: 1, duration: motion.base / 2, useNativeDriver: true }),
    ]).start();
  };

  /** Brief translucent green flash — only with XP this tap really earned */
  const flashCorrect = () => {
    if (reduceMotion) return;
    Animated.sequence([
      Animated.timing(flashAnim, { toValue: 1, duration: 60,  useNativeDriver: true }),
      Animated.timing(flashAnim, { toValue: 0, duration: 380, useNativeDriver: true }),
    ]).start();
  };

  // The answer for the current question is decided synchronously here: React
  // state lags a render behind, so a double tap or a fast wrong→right pair
  // could both pass a state-based guard (double advance, or a retry scored as
  // a first attempt).
  const attemptRef = useRef({ q: restored ? restored.currentQ : -1, tried: new Set<number>(restored?.tried ?? []), answered: false });

  const handleSelect = (index: number) => {
    const q = questions[currentQ];
    if (!q) return; // guard: question may not exist during rapid-tap / state transitions
    if (attemptRef.current.q !== currentQ) {
      attemptRef.current = { q: currentQ, tried: new Set(), answered: false };
    }
    const attempt = attemptRef.current;
    // Already answered correctly or already tried this wrong option — ignore
    if (attempt.answered || attempt.tried.has(index)) return;
    const isFirstAttempt = attempt.tried.size === 0;
    // A re-ask is practice: no XP, no SRS, no score.
    const graded = !q.reask;

    if (index === q.correctIndex) {
      // ✅ Correct answer selected
      attempt.answered = true;
      setIsAnsweredCorrectly(true);

      // Policy A: only a first-attempt correct earns XP and moves the streak.
      const score = computeAnswerXp({ isFirstAttempt: isFirstAttempt && graded, streak, streakBonusEnabled });
      if (score.newStreak !== null) setStreak(score.newStreak);
      const totalXp = score.baseXp + score.bonusXp;

      // What this tap may show and say follows from the score: a retry or a
      // re-ask only confirms; the reducer pays a word once per day, so its XP
      // is not shown again (Results retry, re-quiz, reopen).
      const feedback = correctAnswerFeedback({ score, alreadyPaidToday: state.quizXpWordIds.includes(q.word.id) });
      popCheck();
      if (feedback.rewardFlash) flashCorrect();
      if (feedback.streakMilestone) pulseStreak();
      haptic(feedback.haptic);
      SoundService.playCorrect();
      AccessibilityInfo.announceForAccessibility(feedback.announcement);
      if (feedback.shownXp > 0) xpPopupRef.current?.show(feedback.shownXp, xpPopupAnchor(optionFrames.current[index]));
      if (totalXp > 0) {
        dispatch({ type: 'AWARD_QUIZ_XP', wordId: q.word.id, amount: totalXp });
      }

      // Only count as correct if no wrong attempts for this question
      commitTally(tallyAnswer(tallyRef.current, { wordId: q.word.id, graded, isFirstAttempt, correct: true }));
      if (graded && isFirstAttempt) {
        dispatch({ type: 'COUNT_QUIZ_ANSWER', correct: true });
        dispatch({
          type: 'MARK_WORD_LEARNED',
          wordId: q.word.id,
          evidence: q.direction === 'meaning-term' ? 'recall' : 'recognition',
        });
      } else if (graded) {
        // Wrong first, eventually correct — word stays difficult but move review to tomorrow
        // so it doesn't resurface immediately in the next lesson.
        dispatch({ type: 'SCHEDULE_WORD_REVIEW', wordId: q.word.id });
      }
      saveLesson({
        answered: true,
        tally: tallyRef.current,
        ...(score.newStreak !== null ? { streak: score.newStreak } : {}),
      });

      advance.schedule(() => {
        if (currentQ + 1 >= questionsRef.current.length) {
          finishQuiz(tallyRef.current);
        } else {
          setCurrentQ(prev => prev + 1);
          saveLesson({ currentQ: currentQ + 1, tried: [], answered: false });
        }
      });
    } else {
      // ❌ Wrong answer selected — only increment incorrect on FIRST wrong attempt
      attempt.tried.add(index);
      shake();
      haptic('error');
      SoundService.playWrong();
      AccessibilityInfo.announceForAccessibility(wrongAnswerAnnouncement());
      const wrongStreak = wrongAnswerStreak({ graded });
      if (wrongStreak !== null) setStreak(wrongStreak);
      setWrongIndices(prev => [...prev, index]);
      commitTally(tallyAnswer(tallyRef.current, { wordId: q.word.id, graded, isFirstAttempt, correct: false }));
      if (graded && isFirstAttempt) {
        dispatch({ type: 'COUNT_QUIZ_ANSWER', correct: false });
        dispatch({ type: 'ADD_DIFFICULT_WORD', wordId: q.word.id });
        // Ask it once more a couple of questions later, with fresh options.
        const fresh = questionsFor([q.word], () => q.direction)[0];
        replaceQuestions(scheduleReask(questionsRef.current, currentQ, isPlayableQuestion(fresh) ? fresh : q));
      }
      saveLesson({
        tried: [...attempt.tried],
        tally: tallyRef.current,
        ...(wrongStreak !== null ? { streak: wrongStreak } : {}),
        ...(graded && isFirstAttempt ? { questions: questionsRef.current.map(toStoredQuestion) } : {}),
      });
    }
  };

  const finishQuiz = ({ correct, incorrect, wrongWordIds }: QuizTally) => {
    // Update streak here so it fires for ALL quiz paths:
    //   regular   → Home → Flashcard → Quiz (UPDATE_STREAK guard prevents double-count)
    //   reinforce → Home → Quiz directly (only call, would otherwise be missed)
    //   difficult → Home → Quiz directly (same as above)
    SoundService.playComplete();
    if (lessonId) {
      // Home animates its goal ring for this finish when the user returns
      // (utils/goalFeedback); FINISH_LESSON counts only the active lesson.
      if (state.activeLesson?.id === lessonId) markLessonFinished(dayString(Date.now()));
      dispatch({ type: 'FINISH_LESSON', id: lessonId });
    }
    dispatch({ type: 'UPDATE_STREAK' });
    dispatch({
      type: 'SET_SESSION_RESULTS',
      results: { correct, incorrect, wrongWordIds, xpBefore: xpBeforeRef.current },
    });
    // Results needs the kind and focus: a redo and Zorlu Kelimeler show no
    // ad (utils/adPolicy adFreeSession).
    navigation.replace('Results', { kind: lessonKind, focus: route?.params?.focus, replay: route?.params?.source === 'practice' ? 'quiz' : undefined });
  };

  // All four options of a question get ONE size (utils/textFit): sized one by
  // one, only a long correct answer shrank, which gave it away.  Every
  // question's options are measured up front, so a new question shows at once.
  const optionWidths = useTextWidths(questions.flatMap(x => x.options), styles.optionText, { maxFontSizeMultiplier: QUIZ_OPTION.maxScale });
  const [optionRowWidth, setOptionRowWidth] = useState(0);
  const currentWidths = optionWidths.measured(questions[currentQ]?.options ?? []);
  const fitReady = currentWidths !== null && optionRowWidth > 0;
  const optionsVisible = useRevealAfterMeasure(fitReady, currentQ, questions.length > 0);
  const optionFit = fitReady ? quizOptionFit(currentWidths!, optionRowWidth, fontScale) : { scale: 1, layout: 0, fits: true };
  const optionPad = QUIZ_OPTION.pads[optionFit.layout];

  if (questions.length === 0 && unavailable) {
    return (
      <View style={[styles.container, styles.unavailable, { backgroundColor: theme.background }]}>
        <Text accessibilityRole="header" style={[typography.h3, { color: theme.text, textAlign: 'center' }]}>{t('quiz.unavailable.title')}</Text>
        <Text style={[typography.body, { color: theme.textSecondary, textAlign: 'center', marginTop: spacing.sm, marginBottom: spacing.lg }]}>{t('quiz.unavailable.body')}</Text>
        <Button title={t('quiz.unavailable.back')} onPress={confirmExit} theme={theme} size="lg" />
      </View>
    );
  }

  if (questions.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={{ color: theme.text, fontSize: 16 }}>{t('quiz.preparing')}</Text>
      </View>
    );
  }

  const q = questions[currentQ];
  if (!q) return null; // guard: currentQ may briefly equal questions.length during finish transition
  const qLang = wordMeaningLang(q.word) ?? sessionLang;
  const qLangName = LANGUAGE_NAMES[getUiLang()][qLang];
  const toTerm = q.direction === 'meaning-term';

  // Fix 3: option coloring logic
  const getOptionColors = (index: number): { bg: string; border: string; text: string } => {
    if (isAnsweredCorrectly && index === q.correctIndex) {
      // User just got it right — this is the selected correct option
      return { bg: theme.correctLight, border: theme.correct, text: theme.correct };
    }
    if (wrongIndices.includes(index)) {
      // This option was tried and is wrong
      return { bg: theme.incorrectLight, border: theme.incorrect, text: theme.incorrect };
    }
    // Default
    return { bg: theme.surface, border: theme.border, text: theme.text };
  };

  const hasWrongAttempt = wrongIndices.length > 0;
  const showHint = hasWrongAttempt && !isAnsweredCorrectly;
  const hintAbove = hintFitsAbove({ room: hintRoom, hintHeight });
  const hint = <Notice tone="neutral" icon="bulb-outline" message={t('quiz.keepGoing')} theme={theme} />;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        {/* Header: fixed above the scrolling body, so its counters are capped
            like the flashcard deck's (1.5). */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={openExitModal}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={t('quiz.exit')}
          >
            <Ionicons name="close" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <ProgressBar
              value={currentQ + 1}
              max={questions.length}
              theme={theme}
              accessibilityLabel={t('quiz.progressLabel')}
              valueText={t('quiz.questionOf', { n: currentQ + 1, total: questions.length })}
            />
            <Text maxFontSizeMultiplier={1.5} style={[styles.progressCount, { color: theme.textSecondary }]}>
              {t('quiz.questionOf', { n: currentQ + 1, total: questions.length })}
            </Text>
          </View>
          <View
            style={styles.scoreRow}
            accessible
            // First attempts only (tallyAnswer): a retry turns its option
            // green but does not move ✓ — the label says what is counted.
            accessibilityLabel={t('quiz.firstTry', { correct: tally.correct, wrong: tally.incorrect })}
          >
            <View style={[styles.scorePill, { backgroundColor: theme.correctLight }]}>
              <Ionicons name="checkmark" size={14} color={theme.correct} />
              <Text maxFontSizeMultiplier={1.5} style={[styles.scoreText, { color: theme.correct }]}>{tally.correct}</Text>
            </View>
            <View style={[styles.scorePill, { backgroundColor: theme.incorrectLight }]}>
              <Ionicons name="close" size={14} color={theme.incorrect} />
              <Text maxFontSizeMultiplier={1.5} style={[styles.scoreText, { color: theme.incorrect }]}>{tally.incorrect}</Text>
            </View>
          </View>
        </View>

        {/* Short content: the options sit low, in the thumb zone (the spacer
            grows).  Long content and large text: the body simply scrolls. */}
        <ScrollView
          ref={bodyScrollRef}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={false}
        >
          <View style={styles.questionArea}>
            {q.reask && (
              <View
                style={styles.reaskRow}
                accessible
                accessibilityLabel={t('quiz.reaskA11y')}
                accessibilityHint={t('quiz.reaskHint')}
              >
                <View style={[styles.reaskChip, { backgroundColor: toneColors(theme, 'info').bg }]}>
                  <Ionicons name="repeat" size={14} color={toneColors(theme, 'info').fg} />
                  <Text maxFontSizeMultiplier={1.5} style={[styles.reaskChipText, { color: toneColors(theme, 'info').fg }]}>{t('quiz.reaskChip')}</Text>
                </View>
                <View style={[styles.reaskChip, { backgroundColor: theme.surfaceSecondary }]}>
                  <Text maxFontSizeMultiplier={1.5} style={[styles.reaskChipText, { color: theme.textSecondary }]}>{t('quiz.noXp')}</Text>
                </View>
              </View>
            )}
            {/* Question card: the Iris family in both modes.  One VoiceOver
                element carries the full question; the streak pill is its own. */}
            <View style={[styles.questionCard, { backgroundColor: theme.family.iris.fill, borderColor: theme.family.iris.line }]}>
              <View
                accessible
                accessibilityLabel={`${t('quiz.questionOf', { n: currentQ + 1, total: questions.length })}. ${q.prompt}. ${toTerm ? t('quiz.termA11y') : t('quiz.meaningA11y', { lang: qLangName })}`}
                style={styles.questionGroup}
              >
                <View style={styles.directionRow}>
                  <Text maxFontSizeMultiplier={1.5} style={[styles.directionText, { color: theme.family.iris.ink }]}>
                    {toTerm ? langBadge(qLang) : langBadge('en')}
                  </Text>
                  <Ionicons name="arrow-forward" size={12} color={theme.family.iris.ink} />
                  <Text maxFontSizeMultiplier={1.5} style={[styles.directionText, { color: theme.family.iris.ink }]}>
                    {toTerm ? langBadge('en') : langBadge(qLang)}
                  </Text>
                </View>
                {/* A single long word shrinks rather than breaking mid-word; a
                    phrase (a meaning prompt) wraps without being cut off. */}
                <Text
                  maxFontSizeMultiplier={1.3}
                  numberOfLines={/\s/.test(q.prompt) ? undefined : 1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  style={[styles.questionWord, { color: theme.text }]}
                >
                  {q.prompt}
                </Text>
                <Text maxFontSizeMultiplier={2} style={[styles.instruction, { color: theme.textSecondary }]}>
                  {toTerm ? t('quiz.pickTerm') : t('quiz.pickMeaning', { lang: qLangName })}
                </Text>
              </View>
              {streak >= 3 && (
                <Animated.View
                  accessible
                  accessibilityLabel={t('quiz.streakA11y', { n: streak })}
                  style={[styles.streakBadge, { backgroundColor: theme.reward.ember.fill, transform: [{ scale: streakPulse }] }]}
                >
                  <MaterialCommunityIcons name="fire" size={16} color={theme.reward.ember.ink} />
                  <Text maxFontSizeMultiplier={1.5} style={[styles.streakBadgeText, { color: theme.reward.ember.ink }]}>{t('quiz.streakBadge', { n: streak })}</Text>
                </Animated.View>
              )}
            </View>
          </View>

          {/* Flexible space; the hint after a wrong tap fills it when it fits,
              so the options do not move under the finger. */}
          <View
            // With the hint below, the gap keeps its height so the hint does
            // not pull the options up.  (A streak pill vanishing on a wrong
            // tap still shortens the card, as it did before Faz 2.)
            style={[styles.flexSpace, showHint && !hintAbove && Number.isFinite(hintRoom) && { minHeight: hintRoom }]}
            onLayout={e => { if (!showHint) setHintRoom(e.nativeEvent.layout.height); }}
          >
            {showHint && hintAbove && <View style={styles.hintArea}>{hint}</View>}
          </View>

          {/* Options */}
          <Animated.View
            // Held invisible until this question's options are measured, so
            // their size never visibly jumps.
            style={[styles.optionsArea, { opacity: optionsVisible ? 1 : 0, transform: [{ translateX: shakeAnim }] }]}
            onLayout={e => setOptionRowWidth(e.nativeEvent.layout.width - 2 * spacing.lg)}
          >
            {q.options.map((option, index) => {
              const colors = getOptionColors(index);
              const isCorrectPick = isAnsweredCorrectly && index === q.correctIndex;
              const isWrongPick = wrongIndices.includes(index);
              const isDisabled = isWrongPick || isAnsweredCorrectly;
              const letter = String.fromCharCode(65 + index);
              return (
                <TouchableOpacity
                  key={index}
                  onPress={() => handleSelect(index)}
                  onLayout={e => { optionFrames.current[index] = e.nativeEvent.layout; }}
                  activeOpacity={isDisabled ? 1 : 0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`${letter}: ${option}${isCorrectPick ? t('quiz.optionCorrect') : isWrongPick ? t('quiz.optionWrong') : ''}`}
                  accessibilityState={{ disabled: isDisabled, selected: isCorrectPick || isWrongPick }}
                  style={[
                    styles.option,
                    {
                      paddingHorizontal: optionPad,
                      gap: optionPad,
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      opacity: isDisabled && !isWrongPick && !isAnsweredCorrectly ? 0.5 : 1,
                    },
                  ]}
                >
                  {/* The letter badge stays a visible circle in every state: on a
                      tinted (correct / wrong) row it is a surface disc ringed in
                      the state's ink. */}
                  <View
                    style={[
                      styles.optionBadge,
                      isCorrectPick || isWrongPick
                        ? { backgroundColor: theme.surface, borderColor: colors.border }
                        : { backgroundColor: theme.surfaceSecondary, borderColor: 'transparent' },
                    ]}
                  >
                    {/* The badge is a fixed 38 pt circle and the letter is already in
                        the button's label, so its text is capped; uncapped it was
                        clipped at the largest accessibility size. */}
                    <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={[styles.optionBadgeText, { color: colors.text }]}>
                      {letter}
                    </Text>
                  </View>
                  {/* The question's shared size fits its widest word on one line;
                      a phrase wraps between words and the row grows (the body
                      scrolls).  No per-option shrinking. */}
                  <Text
                    maxFontSizeMultiplier={QUIZ_OPTION.maxScale}
                    style={[styles.optionText, { color: colors.text, fontSize: QUIZ_OPTION.fontSize * optionFit.scale }]}
                  >
                    {option}
                  </Text>
                  <View style={styles.optionIconSlot}>
                    {isCorrectPick && (
                      <Animated.View style={{ transform: [{ scale: checkScale }] }}>
                        <Ionicons name="checkmark-circle" size={22} color={theme.correct} />
                      </Animated.View>
                    )}
                    {isWrongPick && <Ionicons name="close-circle" size={22} color={theme.incorrect} />}
                  </View>
                </TouchableOpacity>
              );
            })}
            {/* "+N XP" rises from the tapped option; same coordinates as the
                frames above, drawn over them, never touchable. */}
            <XPPopup ref={xpPopupRef} theme={theme} />
          </Animated.View>
          {/* No room above (large text, small screen): below, as before. */}
          {showHint && !hintAbove && <View style={styles.hintArea}>{hint}</View>}
        </ScrollView>
        {/* Invisible copy that measures the hint at the current text size; it
            takes no space and is hidden from VoiceOver. */}
        <View
          style={[styles.hintArea, styles.hintMeasure]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={e => setHintHeight(e.nativeEvent.layout.height)}
        >
          {hint}
        </View>
        {optionWidths.measurer}
      </SafeAreaView>

      {/* ── Green success flash overlay ── */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: theme.correct,
            opacity: flashAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 0.1],
            }),
          },
        ]}
      />

      {/* ── Exit confirmation modal ── */}
      <Modal
        visible={showExitModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowExitModal(false)}
      >
        <View style={styles.modalOverlay} accessibilityViewIsModal>
          <View style={[styles.modalCard, { backgroundColor: theme.card }, elevation(theme, 'lg')]}>
            <ModalScroll
              footer={
                <>
                  <TouchableOpacity
                    onPress={() => setShowExitModal(false)}
                    accessibilityRole="button"
                    style={[styles.modalBtnPrimary, { backgroundColor: theme.primaryFill }]}
                  >
                    <Text maxFontSizeMultiplier={1.5} style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>{t('quiz.continue')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={confirmExit}
                    accessibilityRole="button"
                    style={styles.modalBtnSecondary}
                  >
                    <Text maxFontSizeMultiplier={1.5} style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>{t('common.exitAnyway')}</Text>
                  </TouchableOpacity>
                </>
              }
            >
              <Text accessibilityRole="header" maxFontSizeMultiplier={DIALOG_MAX_SCALE.title} style={[styles.modalTitle, { color: theme.text }]}>{t('quiz.exitTitle')}</Text>
              <Text maxFontSizeMultiplier={DIALOG_MAX_SCALE.body} style={[styles.modalMessage, { color: theme.textSecondary }]}>
                {lessonId
                  ? t('quiz.exitSaved')
                  : t('quiz.exitLost')}
              </Text>
            </ModalScroll>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  unavailable: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  backBtn: {
    width: minTouch,
    height: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -spacing.sm,
  },
  progressCount: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  scoreText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    fontVariant: ['tabular-nums'],
  },
  body: {
    flexGrow: 1,
    paddingBottom: spacing.md,
  },
  questionArea: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  reaskRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    marginBottom: spacing.sm + 4,
  },
  reaskChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md - 4,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  reaskChipText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
  },
  questionCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    // Grows with the screen (132 pt on an SE, ~190 on a Pro Max) so the word
    // keeps its weight on tall phones; options never move on answer.
    minHeight: Math.max(132, Math.round(Dimensions.get('window').height * 0.2)),
  },
  questionGroup: {
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  directionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  directionText: {
    ...typography.label,
    fontFamily: 'Inter_700Bold',
  },
  questionWord: {
    ...typography.word,
    textAlign: 'center',
    letterSpacing: -1,
    fontFamily: 'Inter_800ExtraBold',
  },
  instruction: {
    ...typography.caption,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md - 4,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  streakBadgeText: {
    fontWeight: '700',
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Inter_700Bold',
    fontVariant: ['tabular-nums'],
  },
  flexSpace: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    minHeight: spacing.md,
  },
  optionsArea: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  option: {
    borderRadius: radius.md,
    borderWidth: QUIZ_OPTION.border,
    minHeight: 56,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  optionBadge: {
    width: QUIZ_OPTION.badge,
    height: QUIZ_OPTION.badge,
    borderRadius: QUIZ_OPTION.badge / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBadgeText: {
    fontSize: 14,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
  },
  optionText: {
    fontSize: QUIZ_OPTION.fontSize,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    flex: 1,
  },
  optionIconSlot: {
    width: QUIZ_OPTION.icon,
    height: QUIZ_OPTION.icon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintArea: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  hintMeasure: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  modalCard: {
    width: '100%',
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'stretch',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  modalMessage: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  modalBtnPrimary: {
    minHeight: minTouch,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnPrimaryText: {
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
  },
  modalBtnSecondary: {
    minHeight: minTouch,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  modalBtnSecondaryText: {
    fontSize: 15,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },
});
