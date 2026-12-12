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
  type ScrollViewInstance,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApp } from '../context/AppContext';
import { Word, vocabulary } from '../data/vocabulary';
import { generateQuiz, chooseDirection, scheduleReask, QuizQuestion, QuizDirection } from '../utils/quizGenerator';
import { computeAnswerXp, wrongAnswerStreak, tallyAnswer, EMPTY_TALLY, type QuizTally } from '../utils/quizScoring';
import { getTheme, toneColors, spacing, radius, typography, elevation, minTouch } from '../utils/theme';
import { SoundService } from '../utils/sound';
import { XPPopup, XPPopupHandle } from '../components/XPPopup';
import { ProgressBar } from '../components/ProgressBar';
import { Notice } from '../components/Notice';
import { ModalScroll } from '../components/ModalScroll';
import { useReduceMotion } from '../hooks/useReduceMotion';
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
  route?: { params?: { selfRatings?: Record<number, 'know' | 'dont_know'>; exitTarget?: 'myWords'; source?: 'lesson' | 'review' | 'difficult' | 'myWords'; kind?: LessonKind; focus?: SessionFocus } };
}

export const QuizScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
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
  const shakeAnim  = useRef(new Animated.Value(0)).current;
  const scaleAnim  = useRef(new Animated.Value(1)).current;
  const flashAnim  = useRef(new Animated.Value(0)).current;  // green overlay flash
  const xpPopupRef = useRef<XPPopupHandle>(null);

  const exitTarget = route?.params?.exitTarget;
  // A1: only a new-word lesson earns the streak bonus — not a redo session.
  const streakBonusEnabled = route?.params?.source === 'lesson' && lessonEarnsStreakBonus(lessonKind);

  const confirmExit = () => {
    setShowExitModal(false);
    if (exitTarget === 'myWords') {
      navigation.replace('Main', { initialTab: 'myWords' });
    } else {
      navigation.replace('Main');
    }
  };

  // Distractors come from the user's level; the whole built-in vocabulary is
  // only a fallback when the level cannot supply three safe same-POS options.
  const questionsFor = (words: Word[], directionFor: (w: Word) => QuizDirection) =>
    generateQuiz(words, state.level ?? words[0].level, undefined, { directionFor, fallbackPool: vocabulary });

  useEffect(() => {
    if (restored) {
      // Every saved question was already answered: the quiz is over.
      if (restored.done) finishQuiz(tallyRef.current);
      return;
    }
    const words = state.sessionWords;
    if (words.length > 0 && state.level) {
      // Recognition (EN→TR) first; TR→EN once the word has been recognised.
      const qs = questionsFor(words, w => chooseDirection(state.wordProgress[w.id]));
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

  // Hardware back button — show modal instead of immediate exit
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowExitModal(true);
      return true;
    });
    return () => sub.remove();
  }, []);

  // iOS gesture / React Navigation back — intercept before screen pops
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e: any) => {
      if (e.data.action.type !== 'GO_BACK') return;
      e.preventDefault();
      setShowExitModal(true);
    });
    return unsub;
  }, [navigation]);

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
    bodyScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [currentQ]);

  const shake = () => {
    if (reduceMotion) return;
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 12, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -12, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const bounce = () => {
    if (reduceMotion) return;
    Animated.sequence([
      Animated.spring(scaleAnim, { toValue: 1.08, useNativeDriver: true, speed: 50 }),
      Animated.spring(scaleAnim, { toValue: 1,    useNativeDriver: true, speed: 40 }),
    ]).start();
  };

  /** Brief translucent green flash — reinforces correct answer visually */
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
      bounce();
      flashCorrect();
      haptic('success');
      SoundService.playCorrect();

      // Policy A: only a first-attempt correct earns XP and moves the streak.
      const score = computeAnswerXp({ isFirstAttempt: isFirstAttempt && graded, streak, streakBonusEnabled });
      if (score.newStreak !== null) setStreak(score.newStreak);
      const totalXp = score.baseXp + score.bonusXp;
      if (totalXp > 0) {
        // The reducer pays a word once per day (Results retry, re-quiz, reopen).
        if (!state.quizXpWordIds.includes(q.word.id)) xpPopupRef.current?.show(totalXp);
        dispatch({ type: 'AWARD_QUIZ_XP', wordId: q.word.id, amount: totalXp });
      }

      // Only count as correct if no wrong attempts for this question
      commitTally(tallyAnswer(tallyRef.current, { wordId: q.word.id, graded, isFirstAttempt, correct: true }));
      if (graded && isFirstAttempt) {
        dispatch({ type: 'COUNT_QUIZ_ANSWER', correct: true });
        dispatch({
          type: 'MARK_WORD_LEARNED',
          wordId: q.word.id,
          evidence: q.direction === 'tr-en' ? 'recall' : 'recognition',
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

      setTimeout(() => {
        if (currentQ + 1 >= questionsRef.current.length) {
          finishQuiz(tallyRef.current);
        } else {
          setCurrentQ(prev => prev + 1);
          saveLesson({ currentQ: currentQ + 1, tried: [], answered: false });
        }
      }, 700);
    } else {
      // ❌ Wrong answer selected — only increment incorrect on FIRST wrong attempt
      attempt.tried.add(index);
      shake();
      haptic('error');
      SoundService.playWrong();
      const wrongStreak = wrongAnswerStreak({ graded });
      if (wrongStreak !== null) setStreak(wrongStreak);
      setWrongIndices(prev => [...prev, index]);
      commitTally(tallyAnswer(tallyRef.current, { wordId: q.word.id, graded, isFirstAttempt, correct: false }));
      if (graded && isFirstAttempt) {
        dispatch({ type: 'COUNT_QUIZ_ANSWER', correct: false });
        dispatch({ type: 'ADD_DIFFICULT_WORD', wordId: q.word.id });
        // Ask it once more a couple of questions later, with fresh options.
        const fresh = questionsFor([q.word], () => q.direction)[0];
        replaceQuestions(scheduleReask(questionsRef.current, currentQ, fresh));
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
    if (lessonId) dispatch({ type: 'FINISH_LESSON', id: lessonId });
    dispatch({ type: 'UPDATE_STREAK' });
    dispatch({
      type: 'SET_SESSION_RESULTS',
      results: { correct, incorrect, wrongWordIds, xpBefore: xpBeforeRef.current },
    });
    // Results needs the kind and focus: a redo shows no ad and offers no
    // reminder; Zorlu Kelimeler shows no ad (utils/adPolicy adFreeSession).
    navigation.replace('Results', { kind: lessonKind, focus: route?.params?.focus });
  };

  if (questions.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={{ color: theme.text, fontSize: 16 }}>Quiz hazırlanıyor...</Text>
      </View>
    );
  }

  const q = questions[currentQ];
  if (!q) return null; // guard: currentQ may briefly equal questions.length during finish transition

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

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        {/* Header: fixed above the scrolling body, so its counters are capped
            like the flashcard deck's (1.5). */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => setShowExitModal(true)}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Testten çık"
          >
            <Ionicons name="close" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <ProgressBar
              value={currentQ + 1}
              max={questions.length}
              theme={theme}
              accessibilityLabel="Test ilerlemesi"
              valueText={`Soru ${currentQ + 1} / ${questions.length}`}
            />
            <Text maxFontSizeMultiplier={1.5} style={[styles.progressCount, { color: theme.textSecondary }]}>
              Soru {currentQ + 1} / {questions.length}
            </Text>
          </View>
          <View
            style={styles.scoreRow}
            accessible
            accessibilityLabel={`${tally.correct} doğru, ${tally.incorrect} yanlış`}
          >
            <Ionicons name="checkmark" size={14} color={theme.correct} />
            <Text maxFontSizeMultiplier={1.5} style={[styles.scoreText, { color: theme.correct }]}>{tally.correct}</Text>
            <Text maxFontSizeMultiplier={1.5} style={{ color: theme.textTertiary, marginHorizontal: 4 }}>|</Text>
            <Ionicons name="close" size={14} color={theme.incorrect} />
            <Text maxFontSizeMultiplier={1.5} style={[styles.scoreText, { color: theme.incorrect }]}>{tally.incorrect}</Text>
          </View>
        </View>

        <ScrollView
          ref={bodyScrollRef}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={false}
        >
          {/* Question Word Card */}
          <View style={styles.questionArea}>
            {q.reask && (
              <View style={styles.reaskBlock}>
                <View style={[styles.reaskBadge, { backgroundColor: toneColors(theme, 'info').bg }]}>
                  <Ionicons name="repeat" size={14} color={toneColors(theme, 'info').fg} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                  <Text style={[styles.reaskBadgeText, { color: toneColors(theme, 'info').fg }]}>Yeniden soru</Text>
                </View>
                <Text style={[styles.reaskNote, { color: theme.textSecondary }]}>
                  Yeniden sorulan soru — puan kazandırmaz, üst üste doğru sayını değiştirmez
                </Text>
              </View>
            )}
            <Text style={[styles.questionLabel, { color: theme.textSecondary }]}>
              {q.direction === 'tr-en' ? 'Bu anlamın İngilizcesi hangisi?' : 'Bu kelimenin Türkçe anlamı nedir?'}
            </Text>
            <Animated.View
              style={[
                styles.wordCard,
                { backgroundColor: theme.surface, borderColor: theme.border, transform: [{ scale: scaleAnim }] },
              ]}
            >
              <Text maxFontSizeMultiplier={1.3} style={[styles.questionWord, { color: theme.text }]}>
                {q.prompt}
              </Text>
              {streak >= 3 && (
                <View
                  accessible
                  accessibilityLabel={`Üst üste ${streak} doğru`}
                  style={[styles.streakBadge, { backgroundColor: theme.surface, borderColor: theme.border }]}
                >
                  <MaterialCommunityIcons name="fire" size={16} color={theme.streak} />
                  <Text style={[styles.streakBadgeText, { color: theme.streak }]}>{streak} doğru üst üste</Text>
                </View>
              )}
            </Animated.View>
          </View>

          {/* Options */}
          <Animated.View
            style={[styles.optionsArea, { transform: [{ translateX: shakeAnim }] }]}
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
                  activeOpacity={isDisabled ? 1 : 0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`${letter}: ${option}${isCorrectPick ? ', doğru' : isWrongPick ? ', yanlış' : ''}`}
                  accessibilityState={{ disabled: isDisabled, selected: isCorrectPick || isWrongPick }}
                  style={[
                    styles.option,
                    {
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      opacity: isDisabled && !isWrongPick && !isAnsweredCorrectly ? 0.5 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.optionBadge,
                      {
                        backgroundColor:
                          colors.bg === theme.surface ? theme.surfaceSecondary : colors.bg,
                      },
                    ]}
                  >
                    {/* The badge is a fixed 38 pt circle and the letter is already in
                        the button's label, so its text is capped; uncapped it was
                        clipped at the largest accessibility size. */}
                    <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={[styles.optionBadgeText, { color: colors.text }]}>
                      {letter}
                    </Text>
                  </View>
                  {/* At the largest sizes the answer shrinks to fit instead of being
                      cut off (iPhone SE).  A one-word answer keeps one line: with
                      more, iOS breaks the word before it shrinks the text. */}
                  <Text
                    maxFontSizeMultiplier={2}
                    numberOfLines={/\s/.test(option) ? 3 : 1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={[styles.optionText, { color: colors.text }]}
                  >
                    {option}
                  </Text>
                  <View style={styles.optionIconSlot}>
                    {isCorrectPick && <Ionicons name="checkmark-circle" size={22} color={theme.correct} />}
                    {isWrongPick && <Ionicons name="close-circle" size={22} color={theme.incorrect} />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </Animated.View>

          {/* Hint: shown only after at least one wrong attempt */}
          {hasWrongAttempt && !isAnsweredCorrectly && (
            <View style={styles.hintArea}>
              <Notice tone="neutral" icon="bulb-outline" message="Doğru cevabı seçmeye devam et" theme={theme} />
            </View>
          )}
        </ScrollView>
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
              outputRange: [0, 0.18],
            }),
          },
        ]}
      />

      {/* ── Floating XP reward badge ── */}
      <XPPopup ref={xpPopupRef} />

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
                    <Text maxFontSizeMultiplier={1.5} style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>Teste Devam Et</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={confirmExit}
                    accessibilityRole="button"
                    style={styles.modalBtnSecondary}
                  >
                    <Text maxFontSizeMultiplier={1.5} style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>Yine de çık</Text>
                  </TouchableOpacity>
                </>
              }
            >
              <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>Testten çıkılsın mı?</Text>
              <Text style={[styles.modalMessage, { color: theme.textSecondary }]}>
                {lessonId
                  ? 'Kaldığın yer kaydedildi; Ana Sayfa\'dan devam edebilirsin.'
                  : 'Çıkarsan bu test tamamlanmayacak. Devam etmek ister misin?'}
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
  },
  scoreText: {
    fontSize: 14,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
  },
  body: {
    flexGrow: 1,
    paddingBottom: spacing.lg,
  },
  questionArea: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  reaskBlock: {
    alignItems: 'center',
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  reaskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  reaskBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
  },
  reaskNote: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  questionLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: spacing.md,
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  wordCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    // Grows with the screen (132 pt on an SE, ~190 on a Pro Max) so tall
    // phones do not leave the lower half empty; options never move on answer.
    minHeight: Math.max(132, Math.round(Dimensions.get('window').height * 0.2)),
  },
  questionWord: {
    ...typography.word,
    textAlign: 'center',
    letterSpacing: -1,
    fontFamily: 'Inter_800ExtraBold',
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  streakBadgeText: {
    fontWeight: '700',
    fontSize: 13,
    fontFamily: 'Inter_700Bold',
  },
  optionsArea: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    flex: 1,
  },
  option: {
    borderRadius: radius.md,
    borderWidth: 2,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  optionBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBadgeText: {
    fontSize: 14,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
  },
  optionText: {
    fontSize: 16,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    flex: 1,
  },
  optionIconSlot: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintArea: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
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
