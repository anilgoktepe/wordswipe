import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Dimensions,
  Animated,
  Easing,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
  AccessibilityInfo,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { Button } from '../components/Button';
import { ActionRow } from '../components/ActionRow';
import { BrandSurface } from '../components/BrandSurface';
import { GoalRing } from '../components/GoalRing';
import { WeekStrip } from '../components/WeekStrip';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { getLocalWords, getEffectiveVocab } from '../services/vocabularyService';
import { countMet, countKnownCorrect } from '../utils/progressStats';
import { Theme, getTheme, toneColors, brand, spacing, radius, typography, minTouch, motion, elevation } from '../utils/theme';
import { goalRingModel } from '../utils/goalRing';
import { homeGoalInit, homeGoalStep, type HomeGoalEvent, lastShownGoal, peekLessonFinished, rememberShownGoal, takeLessonFinished } from '../utils/goalFeedback';
import { hapticSuccess } from '../utils/haptics';
import {
  ALL_LESSON_SIZES,
  FREE_SESSION_CAP,
  DEBUG_BYPASS_DAILY_LESSON_GATE,
  showRewardedAd,
  isRewardedAdReady,
} from '../utils/monetization';
import { PremiumGateModal } from '../components/MonetizationModals';
import { REWARDED_UNIT_ID } from '../config/adConfig';
import { rewardedAvailability, rewardedChoice, rewardedLabel } from '../utils/adPolicy';
import { adConsent, useConsentStatus } from '../services/adConsent';
import { reviewSubtitle } from '../utils/reviewQueue';
import { newLessonId, type SavedLessonKind } from '../utils/activeLesson';
import {
  bonusWordsActive as bonusWordsActiveFor,
  lessonLocked as lessonLockedFor,
  canOfferLessonBonus,
  freeLessonsDone,
  homePremiumRow,
  premiumPromptsAllowed,
  dailyGoal,
  homePrimary,
} from '../utils/dailyAllowance';

const { width } = Dimensions.get('window');
const vocabulary = getLocalWords();

const levelLabels = {
  // \u2060 (word joiner) after the hyphen: at large text sizes the CEFR range
  // wrapped as "C1-" / "C2)" (A7).  The joiner itself is invisible.
  easy: 'Başlangıç (A1-\u2060A2)',
  medium: 'Orta (B1-\u2060B2)',
  hard: 'İleri (C1-\u2060C2)',
};

interface Props {
  navigation: any;
}

type FamilyKey = keyof Theme['family'];
type IconName = React.ComponentProps<typeof Ionicons>['name'];

// At these text sizes the hero stacks and the practice grid drops to one
// column, so the plan card stays on the first screen (proposal §2.3 XXL).
const COMPACT_FONT_SCALE = 1.35;
const ENTER = Easing.bezier(...motion.enter);
// Dynamic Type ceilings above the hero, so the learning action stays on the
// first screen at the accessibility sizes (AX5 put it below the fold): every
// word still shows, it just stops growing.  The CTA label keeps the most room.
const HEADING_MAX = 1.5;
const PLAN_TEXT_MAX = 1.6;
const CTA_TEXT_MAX = 2;

const HOW_COUNTED =
  'Günlük hedef: testini bitirdiğin her ders sayılır, yanlışların olsa bile. Yarıda bıraktığın ders sayılmaz.\n\n'
  + 'Son 7 gün: testini bitirdiğin günler işaretlenir. Kaydı olmayan günler nokta olarak görünür.';

/**
 * One practice entry in its concept family (Gök, Kayısı, Böğürtlen, Deniz
 * yeşili).  `onPress` absent = nothing to do right now: a calm neutral card
 * that is read, not pressed.
 */
const PracticeCard: React.FC<{
  family: FamilyKey;
  icon: IconName;
  title: string;
  subtitle: string;
  badge?: string | number;
  onPress?: () => void;
  theme: Theme;
  reduceMotion: boolean;
}> = ({ family, icon, title, subtitle, badge, onPress, theme, reduceMotion }) => {
  const f = theme.family[family];
  const active = !!onPress;
  const label = [title, badge !== undefined ? String(badge) : null, subtitle].filter(Boolean).join(', ');
  const body = (
    <>
      <View style={styles.cardTop}>
        <View style={[styles.cardIcon, { backgroundColor: active ? f.line : theme.surfaceSecondary }]}>
          <Ionicons name={icon} size={22} color={active ? f.ink : theme.textSecondary} />
        </View>
        {badge !== undefined && (
          <View style={[styles.cardBadge, { backgroundColor: theme.surface }]}>
            <Text style={[styles.cardBadgeText, { color: f.ink }]} maxFontSizeMultiplier={1.4}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.cardTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.cardSubtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
    </>
  );
  const frame = active
    ? { backgroundColor: f.fill, borderColor: f.line }
    : { backgroundColor: theme.surface, borderColor: theme.border };
  if (!active) {
    return (
      <View style={[styles.card, frame]} accessible accessibilityRole="text" accessibilityLabel={label}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.card,
        frame,
        pressed && (reduceMotion ? { opacity: 0.7 } : { transform: [{ scale: 0.97 }] }),
      ]}
    >
      {body}
    </Pressable>
  );
};

export const HomeScreen: React.FC<Props> = ({ navigation }) => {
  const isFocused = useIsFocused();
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const compact = fontScale >= COMPACT_FONT_SCALE;
  const oneColumn = compact || windowWidth < 350;

  const { state, dispatch, getDailyWords, getDifficultWordObjects, getReviewQueue, getActiveLessonWords } = useApp();
  // Entrance: one short fade, skipped under Reduce Motion.
  const reduceMotion = useReduceMotion();
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      fadeAnim.setValue(1);
      return;
    }
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: motion.base,
      useNativeDriver: true,
    }).start();
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  const theme = getTheme(state.darkMode);

  // ── Monetization local state — must be before session-size derivations ───
  const isPremium = state.isPremium;

  // ── Free-tier daily allowance (utils/dailyAllowance.ts) ──────────────────
  // FREE_DAILY_LESSONS free lessons a day, shared by every level; the
  // rewarded +5 is a one-time daily extension offered after both are used
  // (never in the first session).  All ad-offer UI, tap-handler guards and
  // reward-callback checks derive from the same rules so they cannot drift.
  //
  // bonusWordsActive — the +5 was claimed today and its lesson has not
  //   started yet.  Drives effectiveCap (+5 words) and the lesson gate bypass.
  const bonusWordsActive = bonusWordsActiveFor(state);
  // canOfferLessonBonusAd — the ONLY condition under which the rewarded
  //   lesson-bonus ad may be shown and played.
  const canOfferLessonBonusAd = canOfferLessonBonus(state);
  // Premium links / rows: not for Premium, not during the first session.
  const showPremiumPrompts = premiumPromptsAllowed(state);
  // No ad can come in this launch (ads off in this build, no rewarded unit,
  // or the consent gate decided against ads): the ad-funded bonus is not
  // offered, instead of a "not ready yet" that never resolves.
  const consentStatus = useConsentStatus();
  const bonusUnavailable =
    rewardedAvailability({ unitId: REWARDED_UNIT_ID, consent: consentStatus, ready: false }) === 'unavailable';

  const [bonusAdLoading, setBonusAdLoading] = useState(false);

  // Premium gate modal
  const [premiumModal, setPremiumModal] = useState<{
    visible: boolean;
    featureTitle: string;
    featureDescription: string;
  }>({ visible: false, featureTitle: '', featureDescription: '' });

  const showPremiumModal = useCallback((title: string, desc: string) => {
    setPremiumModal({ visible: true, featureTitle: title, featureDescription: desc });
  }, []);

  // ── Auto-correct saved lessonSize for free users ─────────────────────────
  // If the user was previously premium (or has a stale default of 20), and
  // is now free, quietly reset their lesson size to the free base of 5.
  const lessonSize = state.lessonSize ?? 20;
  const reviewCap  = isPremium ? lessonSize : FREE_SESSION_CAP;
  useEffect(() => {
    if (!isPremium && lessonSize > FREE_SESSION_CAP) {
      dispatch({ type: 'SET_LESSON_SIZE', size: FREE_SESSION_CAP });
    }
  }, [isPremium, lessonSize, dispatch]);

  // ── Session word counts ──────────────────────────────────────────────────
  // Effective cap: premium = unlimited; bonus active = 10; free base = 5.
  const effectiveCap = isPremium
    ? Infinity
    : bonusWordsActive ? FREE_SESSION_CAP + 5 : FREE_SESSION_CAP;

  // Daily goal: finished lessons (a lesson with a mistake still counts).
  // dailyGoal gives the target; the ring gets the real count, not the
  // clamped goal.done, so a lesson past the goal shows as "+N".
  const goal = dailyGoal(state);
  const today = state.todayDate;
  const lessonsToday = state.dailyLessonsCompleted;

  // ── Goal ring feedback (utils/goalFeedback) ──────────────────────────────
  // The ring shows what Home last showed until Home is focused again; then it
  // animates only for one real lesson finish seen on return, and celebrates
  // only when that finish crossed the goal.  A backup restore, a day change, a
  // Premium switch or a remount shows the new state as it is.  In memory only.
  const [goalView, setGoalView] = useState(() => homeGoalInit({
    shown: lastShownGoal(),
    day: today,
    count: lessonsToday,
    target: goal.target,
    finishedDay: peekLessonFinished(),
  }));
  const goalRef = useRef(goalView);
  const latestGoal = useRef({ day: today, count: lessonsToday });
  latestGoal.current = { day: today, count: lessonsToday };
  // One step of homeGoalStep: the screen draws the state; the next return's
  // baseline and the cheer (haptic + VoiceOver announcement) happen here, once.
  const applyGoal = useCallback((e: HomeGoalEvent) => {
    const r = homeGoalStep(goalRef.current, e);
    goalRef.current = r.state;
    setGoalView(r.state);
    if (r.remember) rememberShownGoal(r.remember);
    if (r.cheer) {
      hapticSuccess();
      AccessibilityInfo.announceForAccessibility('Bugünkü hedefin tamam');
    }
  }, []);
  const { ring, celebrating, inView } = goalView;

  // Home is focused as the stack's entrance fade starts; feedback waits for
  // the fade to end so it is seen, not hidden behind it.  `navigation` is the
  // stack's Main route (TabNavigator is a plain view).  The timer covers a
  // mount with no stack transition (a tab switch remounts Home) or a
  // transition that never reports its end; the measured fade ends ~0.56 s.
  useEffect(() => {
    const show = () => applyGoal({ type: 'inView', ...latestGoal.current });
    const offEnd = navigation.addListener('transitionEnd', show);
    const fallback = setTimeout(show, 2 * motion.celebrate);
    return () => { offEnd(); clearTimeout(fallback); };
  }, [navigation, applyGoal]);
  // Reduce Motion: nothing moves, so there is nothing to wait for.  The
  // setting arrives after the first render, hence an event, not only `focus`.
  useEffect(() => {
    if (reduceMotion) applyGoal({ type: 'inView', ...latestGoal.current });
  }, [reduceMotion, applyGoal]);

  useEffect(() => {
    if (!isFocused) {
      if (goalRef.current.focused) applyGoal({ type: 'blur' });
      return;
    }
    if (!goalRef.current.focused) {
      applyGoal({
        type: 'focus',
        day: today,
        count: lessonsToday,
        target: goal.target,
        finishedDay: takeLessonFinished(),
        shown: lastShownGoal(),
        reduceMotion,
      });
      return;
    }
    applyGoal({ type: 'data', day: today, count: lessonsToday, target: goal.target });
    // Reduce Motion is read when focus begins; its change is the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, today, lessonsToday, goal.target, applyGoal]);

  const ringModel = goalRingModel({ completed: ring.count, target: goal.target });

  // The celebration panel rises in once; Reduce Motion shows it in place.
  const panelAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!celebrating) { panelAnim.setValue(0); return; }
    if (reduceMotion) { panelAnim.setValue(1); return; }
    if (!inView) return;
    const run = Animated.timing(panelAnim, { toValue: 1, duration: motion.celebrate, easing: ENTER, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [celebrating, reduceMotion, inView, panelAnim]);

  // Compute the display word count for the CTA badge, respecting the cap.
  const rawDailyWords = getDailyWords();
  const cappedDailyWords = isPremium
    ? rawDailyWords
    : rawDailyWords.slice(0, effectiveCap);

  // ── User-facing word classifications (raw counts, not internal SRS flags) ─
  // difficult = words the user has not yet recovered from:
  //             • isDifficult flag still set (in active recovery: got some right
  //               but hasn't cleared 3 consecutive yet), OR
  //             • wrongCount > 0 AND correctCount === 0 (wrong, never correct)
  // seenCount = words met: graded in a quiz at least once, not just seeded at
  // session start (progressStats countMet; built-in and custom words).
  const difficultWords = getDifficultWordObjects();
  // Tekrar Et (utils/reviewQueue buildReviewQueue): while any review is due,
  // the session holds due words only — most overdue first, difficult words
  // capped and interleaved — and words left out by the cap stay due for the
  // next session.  With nothing due it offers extra practice (closest to due,
  // skipping the last review session): a success there does not move the
  // schedule, a wrong answer still does.
  const reviewQueue = getReviewQueue(reviewCap);
  const reviewSessionSize = reviewQueue.words.length;

  const effectiveVocab = getEffectiveVocab(vocabulary, state.customWords);
  const seenCount = countMet(effectiveVocab, state.wordProgress);

  const greeting = () => {
    const h = new Date().getHours();
    const base = h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar';
    return state.profileName ? `${base}, ${state.profileName}` : base;
  };

  // ── Session handlers with free-tier caps ─────────────────────────────────

  // ── Paused lesson (A10, utils/activeLesson.ts) ────────────────────────────
  // A lesson the user left resumes where it stopped; resuming uses no daily
  // right (the lesson used its right when it started).
  const activeLesson = state.activeLesson;
  const handleResumeLesson = () => {
    if (!activeLesson) return;
    const words = getActiveLessonWords();
    if (words.length === 0) {
      // Every word of it is gone (deleted custom words): nothing to resume.
      dispatch({ type: 'DISCARD_LESSON', id: activeLesson.id });
      return;
    }
    dispatch({ type: 'SET_SESSION_WORDS', words });
    if (activeLesson.quiz) navigation.navigate('Quiz', { source: 'lesson', kind: activeLesson.kind });
    else navigation.navigate('Flashcard');
  };

  const handleStartLesson = () => {
    // A paused free lesson holds today's right: it resumes, never restarts.
    if (!isPremium && activeLesson) {
      handleResumeLesson();
      return;
    }
    // Free-user daily cap: FREE_DAILY_LESSONS lessons + the optional
    // rewarded bonus lesson.  Home offers no lesson button then (lessonLocked);
    // this guards a stale tap.
    // TODO: restore gate (remove DEBUG_BYPASS_DAILY_LESSON_GATE) before production
    if (lessonLocked) {
      showPremiumModal(
        'Günlük Limit Doldu',
        'Bugünkü ücretsiz derslerini tamamladın. Yarın yeni kelimeler seni bekliyor ya da Premium\'la günde istediğin kadar ders yap.',
      );
      return;
    }
    const words = cappedDailyWords;
    if (words.length === 0) return;
    // START_LESSON records the lesson and uses its right in one step
    // (dailyBonusSessionStarted / dailyFreeLessonsStarted).  Those are the
    // reliable gate sentinels: dailyProgress only counts first-attempt
    // correct answers, so a session with any wrong answer would never use one.
    const kind: SavedLessonKind = isPremium ? 'premium' : bonusWordsActive ? 'free-bonus' : 'free-base';
    dispatch({ type: 'START_LESSON', id: newLessonId(), kind, words });
    navigation.navigate('Flashcard');
  };

  const handleDifficultWords = () => {
    if (difficultWords.length === 0) return;
    // Free users: cap difficult-word review at FREE_SESSION_CAP
    const words = isPremium
      ? difficultWords
      : difficultWords.slice(0, FREE_SESSION_CAP);
    dispatch({ type: 'SET_SESSION_WORDS', words });
    navigation.navigate('Quiz', { source: 'difficult', focus: 'difficult' });
  };

  const handleReviewWords = () => {
    const words = reviewQueue.words;
    if (words.length === 0) return;
    dispatch({ type: 'SET_LAST_REVIEW_WORDS', wordIds: words.map(w => w.id) });
    dispatch({ type: 'SET_SESSION_WORDS', words });
    navigation.navigate('Quiz', { source: 'review' });
  };

  // ── Bonus words rewarded ad ───────────────────────────────────────────────
  // Opens one extra 5-word bonus lesson for today (a lesson of its own, after
  // the free lessons are used — not a longer free lesson).
  //
  // Three layers of eligibility enforcement — all derived from canOfferLessonBonusAd:
  //
  //   Layer 1 (UI)      — button only renders when canOfferLessonBonusAd is true.
  //   Layer 2 (tap)     — guard at the top of this handler; handles stale renders.
  //   Layer 3 (reward)  — re-check at the moment the reward callback fires so that
  //                       even a race (e.g. progress changed while ad was playing)
  //                       cannot produce a valueless claim.
  //
  // Not wrapped in useCallback so the closure always captures the latest state,
  // preventing stale reads of dailyProgress / dailyLessonBonusClaimed.
  const handleBonusWordsAd = () => {
    // Layer 2: tap-time guard — must be eligible at the moment of the tap.
    if (!canOfferLessonBonusAd) {
      // Ineligible (e.g. stale render): show the gate instead of the ad.
      showPremiumModal(
        'Günlük Limit Doldu',
        'Bugünkü ücretsiz derslerini tamamladın. Yarın yeni kelimeler seni bekliyor ya da Premium\'la günde istediğin kadar ders yap.',
      );
      return;
    }
    switch (rewardedChoice({
      isPremium,
      availability: rewardedAvailability({ unitId: REWARDED_UNIT_ID, consent: adConsent.status(), ready: isRewardedAdReady() }),
    })) {
      case 'unavailable':
        return; // not offered (the button is hidden); a stale tap does nothing
      case 'wait':
        Alert.alert(
          'Reklam Hazır Değil',
          'Reklam henüz yüklenmedi. Birkaç saniye bekleyip yeniden dene.',
          [{ text: 'Tamam' }],
        );
        return;
    }
    setBonusAdLoading(true);
    // Starts the full-screen gap as the ad is shown — also when it is closed
    // before the reward.  A rewarded ad has no daily cap here (the bonus is
    // once a day).
    dispatch({ type: 'RECORD_AD_SHOWN', format: 'rewarded' });
    showRewardedAd((rewarded) => {
      setBonusAdLoading(false);
      if (rewarded) {
        // Layer 3: reward-time re-verification.
        // Confirm the bonus can still be honored before dispatching.
        // No game interactions are possible while a full-screen ad is shown,
        // but this guard ensures correctness even in unexpected edge cases.
        // Uses session counters only — not dailyProgress — so eligibility is
        // never affected by first-attempt-correct counts.
        if (canOfferLessonBonus(state)) {
          dispatch({ type: 'CLAIM_LESSON_BONUS' });
        } else {
          // Eligibility was lost while the ad played — show the premium gate
          // rather than silently doing nothing after the user watched an ad.
          showPremiumModal(
            'Günlük Limit Doldu',
            'Reklam oynarken günlük limite ulaşıldı. Premium\'la günde istediğin kadar ders yap.',
          );
        }
      }
    });
  };

  // Words known correct (first attempt, at least once) for the Cümle Kur badge:
  // the same set as the Sentence Builder pool (progressStats).
  const learnedCount = countKnownCorrect(effectiveVocab, state.wordProgress);


  // ── Today plan ───────────────────────────────────────────────────────────
  // Everything below is derived per render (no memo), so the midnight
  // CHECK_NEW_DAY state change refreshes goal, due count and lesson gate.
  const dueCount = reviewQueue.mode === 'due' ? reviewQueue.dueCount : 0;
  const isNewUser = seenCount === 0 && state.xp === 0 && state.streak === 0;
  const isReturning = !isNewUser
    && state.streak === 0
    && state.dailyProgress === 0
    && state.dailyFreeLessonsStarted === 0
    && !state.dailyBonusSessionStarted;

  // Today's free lessons (and any claimed bonus lesson) are used: no lesson
  // button; Home celebrates and foregrounds free practice.
  const lessonLocked = lessonLockedFor(state) && !DEBUG_BYPASS_DAILY_LESSON_GATE;
  const canStartLesson = cappedDailyWords.length > 0 && !lessonLocked;

  // Always a learning action — never Premium (H3).
  const primary = homePrimary({
    hasActiveLesson: !!activeLesson,
    reviewMode: reviewQueue.mode,
    canStartLesson,
    difficultCount: difficultWords.length,
    learnedCount,
  });

  const lockedGateDescription =
    '8, 10, 15 ve 20 kelimelik dersler Premium üyeler için açık. Daha uzun derslerle bir oturumda daha çok kelime çalışırsın.';
  const openLessonSizeGate = () => showPremiumModal('Daha Uzun Dersler', lockedGateDescription);

  const resumeSubtitle = activeLesson && activeLesson.day !== state.todayDate
    ? (isPremium ? 'Önceki günden kalan ders' : 'Önceki günden kalan ders · bugünkü hakkını kullanmaz')
    : 'Kaldığın yerden devam et';
  const ctaTitle =
    primary === 'resume' ? 'Derse Devam Et'
    : primary === 'review' ? 'Tekrara Başla'
    : primary === 'lesson' ? 'Derse Başla'
    : primary === 'practice' ? 'Ekstra Pratik'
    : primary === 'difficult' ? 'Zorlu Kelimeleri Çalış'
    : 'Cümle Kur';
  const ctaSubtitle =
    primary === 'resume' ? resumeSubtitle
    : primary === 'lesson' ? `${cappedDailyWords.length} yeni kelime`
    : primary === 'difficult' ? `${difficultWords.length} zorlu kelime`
    : primary === 'sentence' ? 'Doğru bildiğin kelimelerle cümle kur'
    : reviewSubtitle(reviewQueue);
  const ctaIcon: React.ComponentProps<typeof Ionicons>['name'] =
    primary === 'lesson' || primary === 'resume' ? 'play'
    : primary === 'difficult' ? 'flag-outline'
    : primary === 'sentence' ? 'create-outline'
    : 'refresh';
  const ctaPress =
    primary === 'resume' ? handleResumeLesson
    : primary === 'review' || primary === 'practice' ? handleReviewWords
    : primary === 'difficult' ? handleDifficultWords
    : primary === 'sentence' ? () => navigation.navigate('SentenceBuilder')
    : handleStartLesson;

  // ── Hero colours: the brand field, or flat while the celebration panel
  // holds the screen's one gradient ──
  const flatHero = celebrating;
  const hc = flatHero
    ? {
        title: theme.text,
        sub: theme.textSecondary,
        streakBg: theme.reward.ember.fill, streakInk: theme.reward.ember.ink, streakIcon: theme.streak,
        xpBg: theme.reward.honey.fill, xpInk: theme.reward.honey.ink, xpIcon: theme.xp,
        extraBg: theme.primaryLight, extraInk: theme.primary,
      }
    : {
        title: brand.onBrand,
        sub: brand.onBrandSecondary,
        streakBg: brand.tint, streakInk: brand.onBrand, streakIcon: brand.streak,
        xpBg: brand.tint, xpInk: brand.onBrand, xpIcon: brand.xp,
        extraBg: brand.tint, extraInk: brand.onBrand,
      };
  const showWelcome = isNewUser && lessonsToday === 0;

  const ringBlock = (
    <View style={styles.ringBlock}>
      <GoalRing
        completed={ring.count}
        target={goal.target}
        animate={ring.animate}
        surface={flatHero ? 'plain' : 'brand'}
        theme={theme}
        size={compact ? 56 : 72}
      />
      {/* The real count past the goal; the ring's own VoiceOver value says it. */}
      {ringModel.extraLabel && (
        <View
          style={[styles.extraChip, { backgroundColor: hc.extraBg }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={[styles.extraText, { color: hc.extraInk }]} maxFontSizeMultiplier={1.3}>
            {ringModel.extraLabel} ders
          </Text>
        </View>
      )}
    </View>
  );

  const chips = (
    <View style={styles.chipRow}>
      <View accessible accessibilityRole="text" accessibilityLabel={`Çalışma serisi: ${state.streak} gün`} style={[styles.chip, { backgroundColor: hc.streakBg }]}>
        <MaterialCommunityIcons name="fire" size={18} color={hc.streakIcon} />
        <Text style={[styles.chipText, { color: hc.streakInk }]} maxFontSizeMultiplier={1.4}>{state.streak} gün seri</Text>
      </View>
      <View accessible accessibilityRole="text" accessibilityLabel={`Toplam puan: ${state.xp}`} style={[styles.chip, { backgroundColor: hc.xpBg }]}>
        <Ionicons name="star" size={16} color={hc.xpIcon} />
        <Text style={[styles.chipText, { color: hc.xpInk }]} maxFontSizeMultiplier={1.4}>{state.xp} puan</Text>
      </View>
    </View>
  );

  const heroBody = (
    <>
      <View style={styles.heroTop}>
        {compact && ringBlock}
        <View style={styles.heroTitleBlock}>
          {/* One line, shrunk at large text sizes (same rule as ScreenHeader). */}
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            maxFontSizeMultiplier={compact ? 1.5 : 2}
            style={[styles.heroTitle, { color: hc.title }]}
          >
            {greeting()}
          </Text>
          {state.level ? (
            <Text style={[styles.heroSubtitle, { color: hc.sub }]} maxFontSizeMultiplier={compact ? 1.5 : undefined}>
              {levelLabels[state.level]}
            </Text>
          ) : null}
        </View>
        {!compact && ringBlock}
      </View>

      {showWelcome ? (
        <Text style={[styles.heroWelcome, { color: hc.sub }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>
          Hoş geldin. İlk dersinden sonra günlük hedefin, serin ve puanların burada görünecek.
        </Text>
      ) : chips}

      {/* Nothing to count yet on the welcome hero: no strip, no "Nasıl sayılır?". */}
      {!showWelcome && (
        <View>
          <View style={styles.weekHead}>
            <Text style={[styles.weekTitle, { color: hc.sub }]} maxFontSizeMultiplier={1.3} importantForAccessibility="no" accessibilityElementsHidden>
              SON 7 GÜN
            </Text>
            <TouchableOpacity
              onPress={() => Alert.alert('Nasıl sayılır?', HOW_COUNTED, [{ text: 'Tamam' }])}
              style={styles.howLink}
              accessibilityRole="button"
              accessibilityLabel="Nasıl sayılır?"
              accessibilityHint="Günlük hedefin ve son 7 günün nasıl sayıldığını açıklar"
            >
              <Ionicons name="information-circle-outline" size={16} color={hc.sub} />
              <Text style={[styles.howText, { color: hc.sub }]} maxFontSizeMultiplier={1.5}>Nasıl sayılır?</Text>
            </TouchableOpacity>
          </View>
          <WeekStrip
            now={Date.now()}
            streak={state.streak}
            lastStudyDate={state.lastStudyDate}
            surface={flatHero ? 'plain' : 'brand'}
            theme={theme}
          />
        </View>
      )}
    </>
  );

  // ── Today's plan: the one learning action, never Premium ──
  // "Done" only when the free lessons really finished (freeLessonsDone): the
  // gate counts started lessons, so a paused or discarded lesson locks it too.
  // Rights used without the goal reached get a neutral line, not a "done".
  const nextStep = primary === 'none'
    ? 'Yarın yeni kelimeler seni bekliyor.'
    : 'Şimdi pratikle tekrar edebilirsin.';
  const planStatus = lessonLocked && freeLessonsDone(state)
    ? {
        icon: 'checkmark-circle' as IconName,
        color: theme.correct,
        text: `Bugünkü derslerin tamam. ${nextStep}`,
      }
    : lessonLocked && !state.activeLesson
    ? {
        icon: 'information-circle-outline' as IconName,
        color: theme.info,
        text: `Bugünkü ders hakların kullanıldı. ${nextStep}`,
      }
    : isReturning
      ? {
          icon: 'hand-right-outline' as IconName,
          color: theme.info,
          text: dueCount > 0 ? `Yeniden hoş geldin — ${dueCount} kelimenin tekrarı birikti` : 'Yeniden hoş geldin',
        }
      : null;
  const showSecondaryLesson = primary !== 'lesson' && !lessonLocked && cappedDailyWords.length > 0
    && !(primary === 'resume' && !isPremium);
  const showBonusOffer = canOfferLessonBonusAd && !bonusUnavailable && !bonusAdLoading;
  const showLessonSize = cappedDailyWords.length > 0 && (isPremium || (showPremiumPrompts && !lessonLocked));
  const planHasContent = primary !== 'none' || !!planStatus || showSecondaryLesson || showBonusOffer
    || (!isPremium && bonusAdLoading) || bonusWordsActive || showLessonSize;

  // White CTA on the celebration panel: indigo label (6.97:1 on white, test:theme H2).
  const panelButtonTheme: Theme = { ...theme, primaryFill: brand.onBrand, onPrimary: brand.gradient[0] };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
        >
          <Animated.View style={{ opacity: fadeAnim }}>
            <View style={styles.body}>
              {/* ── Status: greeting, goal ring, streak / XP, last seven days (real data only) ── */}
              {/* One container in both looks: swapping its type remounted the
                  ring as the celebration began, so its fill never animated. */}
              <View
                style={[
                  styles.hero,
                  flatHero
                    ? [{ backgroundColor: theme.surface }, theme.castsShadow ? elevation(theme, 'sm') : { borderWidth: 1, borderColor: theme.border }]
                    : styles.heroOnBrand,
                ]}
              >
                {!flatHero && <BrandSurface style={StyleSheet.absoluteFill} />}
                {heroBody}
              </View>

              {/* ── Goal reached just now: the screen's one celebration ── */}
              {celebrating && (
                <Animated.View
                  style={{
                    marginTop: spacing.lg,
                    opacity: panelAnim,
                    transform: [{ translateY: panelAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
                  }}
                >
                  <LinearGradient
                    colors={brand.celebrationGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.celebration}
                  >
                    <View style={styles.celebrationHead} accessible accessibilityRole="header" accessibilityLabel={`Bugünkü hedefin tamam. ${ringModel.accessibilityValue}`}>
                      <Ionicons name="checkmark-circle" size={28} color={brand.onBrand} />
                      <Text style={styles.celebrationTitle} maxFontSizeMultiplier={HEADING_MAX}>Bugünkü hedefin tamam</Text>
                    </View>
                    <Text style={styles.celebrationBody} maxFontSizeMultiplier={PLAN_TEXT_MAX}>
                      {state.dailyProgress > 0
                        ? `Bugün ${state.dailyProgress} kelimeyi ilk denemede doğru bildin.`
                        : 'Bitirdiğin her ders sayılır, yanlışların olsa bile.'}
                    </Text>
                    {primary !== 'none' ? (
                      <View style={styles.planCta}>
                        <Text style={styles.celebrationNext} maxFontSizeMultiplier={PLAN_TEXT_MAX}>{ctaSubtitle}</Text>
                        <Button
                          title={ctaTitle}
                          onPress={ctaPress}
                          theme={panelButtonTheme}
                          size="lg"
                          maxFontSizeMultiplier={CTA_TEXT_MAX}
                          icon={<Ionicons name={ctaIcon} size={20} color={brand.gradient[0]} />}
                        />
                      </View>
                    ) : (
                      <Text style={styles.celebrationNext}>Yarın yeni kelimeler seni bekliyor.</Text>
                    )}
                    {/* The plan card is hidden while the panel shows: keep its lesson option. */}
                    {showSecondaryLesson && (
                      <TouchableOpacity
                        onPress={handleStartLesson}
                        style={styles.textButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Derse Başla, ${cappedDailyWords.length} yeni kelime`}
                      >
                        <Ionicons name="book-outline" size={18} color={brand.onBrand} />
                        <Text style={[styles.textButtonText, { color: brand.onBrand }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>
                          Derse Başla · {cappedDailyWords.length} yeni kelime
                        </Text>
                      </TouchableOpacity>
                    )}
                  </LinearGradient>
                </Animated.View>
              )}

              {/* ── Today's plan ── */}
              {!celebrating && planHasContent && (
                <View
                  style={[
                    styles.plan,
                    { backgroundColor: theme.surface },
                    theme.castsShadow ? elevation(theme, 'sm') : { borderWidth: 1, borderColor: theme.border },
                  ]}
                >
                  <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.text }]} maxFontSizeMultiplier={HEADING_MAX}>Bugünün planı</Text>

                  {planStatus && (
                    <View style={styles.planStatus} accessible accessibilityRole="text" accessibilityLabel={planStatus.text}>
                      <Ionicons name={planStatus.icon} size={18} color={planStatus.color} />
                      <Text style={[styles.planStatusText, { color: theme.text }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>{planStatus.text}</Text>
                    </View>
                  )}

                  {primary !== 'none' && (
                    <View style={styles.planCta}>
                      <Text style={[styles.ctaSubtitle, { color: theme.textSecondary }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>{ctaSubtitle}</Text>
                      <Button
                        title={ctaTitle}
                        onPress={ctaPress}
                        theme={theme}
                        size="lg"
                        maxFontSizeMultiplier={CTA_TEXT_MAX}
                        icon={<Ionicons name={ctaIcon} size={20} color={theme.onPrimary} />}
                      />
                    </View>
                  )}

                  {showSecondaryLesson && (
                    <TouchableOpacity
                      onPress={handleStartLesson}
                      style={styles.textButton}
                      accessibilityRole="button"
                      accessibilityLabel={`Derse Başla, ${cappedDailyWords.length} yeni kelime`}
                    >
                      <Ionicons name="book-outline" size={18} color={theme.primary} />
                      <Text style={[styles.textButtonText, { color: theme.primary }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>
                        Derse Başla · {cappedDailyWords.length} yeni kelime
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* ── Bonus +5 words rewarded ad (free users, after the free lessons) ── */}
                  {showBonusOffer && (
                    <TouchableOpacity
                      onPress={handleBonusWordsAd}
                      style={styles.textButton}
                      accessibilityRole="button"
                      accessibilityLabel={rewardedLabel('+5 Bonus Kelime', isPremium)}
                    >
                      <Ionicons name="play-circle-outline" size={18} color={theme.primary} />
                      <Text style={[styles.textButtonText, { color: theme.primary }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>{rewardedLabel('+5 Bonus Kelime', isPremium)}</Text>
                    </TouchableOpacity>
                  )}
                  {!isPremium && bonusAdLoading && (
                    <View style={styles.textButton} accessibilityLabel="Reklam yükleniyor" accessible>
                      <ActivityIndicator size="small" color={theme.primary} />
                      <Text style={[styles.textButtonText, { color: theme.textSecondary }]}>Reklam yükleniyor…</Text>
                    </View>
                  )}
                  {bonusWordsActive && (
                    <View style={[styles.bonusActive, { backgroundColor: toneColors(theme, 'success').bg }]} accessible>
                      <Ionicons name="checkmark-circle" size={16} color={theme.correct} />
                      <Text style={[styles.bonusActiveText, { color: theme.correct }]}>+5 bonus kelime aktif</Text>
                    </View>
                  )}

                  {/* ── Lesson size ── */}
                  {showLessonSize && (isPremium ? (
                    <View style={styles.sizeBlock}>
                      <Text style={[styles.sizeLabel, { color: theme.textSecondary }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>Ders büyüklüğü</Text>
                      <View style={[styles.segmented, { backgroundColor: theme.surfaceSecondary }]}>
                        {ALL_LESSON_SIZES.map(size => {
                          const isSelected = lessonSize === size;
                          return (
                            <TouchableOpacity
                              key={size}
                              onPress={() => dispatch({ type: 'SET_LESSON_SIZE', size })}
                              accessibilityRole="button"
                              accessibilityLabel={`${size} kelimelik ders`}
                              accessibilityState={{ selected: isSelected }}
                              style={[
                                styles.segment,
                                isSelected && { backgroundColor: theme.primaryFill },
                              ]}
                            >
                              <Text
                                style={[styles.segmentText, { color: isSelected ? theme.onPrimary : theme.textSecondary }]}
                                maxFontSizeMultiplier={1.4}
                              >
                                {size}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      onPress={openLessonSizeGate}
                      style={styles.textButton}
                      accessibilityRole="button"
                      accessibilityLabel={`Ders: ${FREE_SESSION_CAP} kelime. 8 ile 20 kelimelik dersler Premium'da`}
                    >
                      <Ionicons name="lock-closed-outline" size={14} color={theme.textSecondary} />
                      <Text style={[styles.quietLine, { color: theme.textSecondary }]} maxFontSizeMultiplier={PLAN_TEXT_MAX}>
                        Ders: {FREE_SESSION_CAP} kelime · 8–20 kelimelik dersler Premium'da
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* ── Practice ── */}
              <Text accessibilityRole="header" style={[styles.sectionTitle, styles.practiceTitle, { color: theme.text }]} maxFontSizeMultiplier={HEADING_MAX}>Pratik</Text>
              {(() => {
                const cards: React.ReactElement[] = [];
                if (!isNewUser) {
                  cards.push(
                    <PracticeCard
                      key="review"
                      family="sky"
                      icon="refresh"
                      title="Tekrar Et"
                      subtitle={reviewSubtitle(reviewQueue)}
                      badge={dueCount > 0 ? dueCount : undefined}
                      onPress={reviewQueue.mode === 'none' ? undefined : handleReviewWords}
                      theme={theme}
                      reduceMotion={reduceMotion}
                    />,
                    <PracticeCard
                      key="difficult"
                      family="apricot"
                      icon="flag-outline"
                      title="Zorlu Kelimeler"
                      subtitle={difficultWords.length > 0
                        ? `Teste gir · ${difficultWords.slice(0, 3).map(w => w.word).join(', ')}${difficultWords.length > 3 ? ` +${difficultWords.length - 3}` : ''}`
                        : 'Şu an zorlu kelimen yok'}
                      badge={difficultWords.length > 0 ? difficultWords.length : undefined}
                      onPress={difficultWords.length > 0 ? handleDifficultWords : undefined}
                      theme={theme}
                      reduceMotion={reduceMotion}
                    />,
                  );
                }
                cards.push(
                  <PracticeCard
                    key="sentence"
                    family="blackberry"
                    icon="create-outline"
                    title="Cümle Kur"
                    subtitle={learnedCount === 0
                      ? 'Önce birkaç kelime öğren, sonra cümle kur'
                      : isPremium
                        ? 'Doğru bildiğin kelimelerle cümle kur, puan kazan'
                        // Free gets the local quick check only, which never awards points.
                        : 'Doğru bildiğin kelimelerle cümle kur'}
                    badge={learnedCount > 0 ? `${learnedCount} kelime` : undefined}
                    onPress={() => navigation.navigate('SentenceBuilder')}
                    theme={theme}
                    reduceMotion={reduceMotion}
                  />,
                );
                if (!isNewUser) {
                  cards.push(
                    <PracticeCard
                      key="pool"
                      family="seaGreen"
                      icon="library-outline"
                      title="Kelime Havuzu"
                      subtitle="Kelimelerini aşamalarına göre gör"
                      onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'all' })}
                      theme={theme}
                      reduceMotion={reduceMotion}
                    />,
                  );
                }
                // A lone card (new user: Cümle Kur only) takes the full width.
                const perRow = oneColumn || cards.length === 1 ? 1 : 2;
                const rows: React.ReactElement[][] = [];
                for (let i = 0; i < cards.length; i += perRow) rows.push(cards.slice(i, i + perRow));
                return (
                  <View style={styles.grid}>
                    {rows.map((row, i) => (
                      <View key={i} style={styles.gridRow}>
                        {row}
                        {row.length < perRow && <View style={styles.gridFiller} />}
                      </View>
                    ))}
                  </View>
                );
              })()}

              {/* ── Premium: a calm secondary row once today's free goal is finished ── */}
              {homePremiumRow(state) && !DEBUG_BYPASS_DAILY_LESSON_GATE && !celebrating && (
                <ActionRow
                  icon="sparkles"
                  title="Premium'la günde istediğin kadar ders"
                  subtitle="Daha uzun dersler, AI cümle analizi"
                  tone="neutral"
                  onPress={() => navigation.navigate('Premium')}
                  theme={theme}
                  style={{ marginTop: spacing.lg }}
                />
              )}
            </View>
          </Animated.View>
        </ScrollView>
      </SafeAreaView>

      {/* ── Premium gate modal ── */}
      <PremiumGateModal
        visible={premiumModal.visible}
        featureTitle={premiumModal.featureTitle}
        featureDescription={premiumModal.featureDescription}
        theme={theme}
        onClose={() => setPremiumModal(m => ({ ...m, visible: false }))}
        onUpgrade={() => {
          setPremiumModal(m => ({ ...m, visible: false }));
          navigation.navigate('Premium');
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingBottom: spacing.xxl, flexGrow: 1 },
  body: { paddingHorizontal: spacing.md + 4 },

  /* Status hero */
  hero: {
    borderRadius: radius.lg,
    marginTop: spacing.sm,
    padding: spacing.md + 4,
    gap: spacing.md,
  },
  heroOnBrand: { overflow: 'hidden' },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroTitleBlock: { flex: 1, gap: 2 },
  heroTitle: {
    ...typography.h2,
    lineHeight: undefined,
  },
  heroSubtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
  },
  heroWelcome: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
  },
  ringBlock: { alignItems: 'center', gap: spacing.xs },
  extraChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  extraText: {
    ...typography.caption,
    fontFamily: 'Inter_700Bold',
    fontVariant: ['tabular-nums'],
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  chipText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
  },
  weekHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
    marginTop: -spacing.sm,
  },
  weekTitle: {
    ...typography.label,
  },
  howLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouch,
    marginLeft: 'auto',
  },
  howText: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
  },

  /* Today's plan */
  plan: {
    marginTop: spacing.lg,
    padding: spacing.md + 4,
    borderRadius: radius.lg,
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.h4,
  },
  planStatus: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  planStatusText: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 21,
    flex: 1,
  },
  planCta: {
    gap: spacing.sm,
  },
  ctaSubtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
  },

  /* Celebration panel (brand.celebrationGradient — the screen's one gradient while shown) */
  celebration: {
    borderRadius: radius.lg,
    padding: spacing.md + 4,
    gap: spacing.sm,
  },
  celebrationHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  celebrationTitle: {
    ...typography.h3,
    color: brand.onBrand,
    flexShrink: 1,
  },
  celebrationBody: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: brand.onBrandSecondary,
  },
  celebrationNext: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
    color: brand.onBrandSecondary,
    marginTop: spacing.xs,
  },

  /* Quiet text buttons and lines */
  textButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: minTouch,
  },
  textButtonText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
    flexShrink: 1,
  },
  quietLine: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
    flexShrink: 1,
  },
  bonusActive: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  bonusActiveText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
  },

  /* Lesson size (Premium) */
  sizeBlock: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  sizeLabel: {
    ...typography.caption,
    fontSize: 14,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: radius.full,
    padding: 3,
  },
  segment: {
    flex: 1,
    minHeight: minTouch - 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
  },
  segmentText: {
    ...typography.bodyBold,
  },

  /* Practice grid */
  practiceTitle: { marginTop: spacing.lg, marginBottom: spacing.sm },
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12 },
  gridFiller: { flex: 1 },
  card: {
    flex: 1,
    minHeight: 112,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    flexShrink: 1,
  },
  cardBadgeText: {
    ...typography.caption,
    fontFamily: 'Inter_700Bold',
    fontVariant: ['tabular-nums'],
  },
  cardTitle: {
    ...typography.h4,
  },
  cardSubtitle: {
    ...typography.caption,
  },

  /* Pre-existing styles no longer referenced by this screen (left untouched) */
  sizeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  freeCapBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: 'transparent',
  },
  freeCapText: {
    fontSize: 10,
    fontWeight: '600',
  },
  learnedCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    borderRadius: radius.xl,
    padding: spacing.md,
    borderWidth: 1.5,
  },
  learnedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  learnedTitle: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
  },
  learnedSubtitle: {
    ...typography.caption,
    marginTop: 2,
  },
  reinforceBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  chipScroll: {
    marginTop: spacing.xs,
  },
  wordChip: {
    borderRadius: radius.md,
    padding: spacing.sm,
    marginRight: spacing.sm,
    minWidth: 80,
    alignItems: 'center',
  },
  wordChipText: {
    fontWeight: '700',
    fontSize: 13,
    fontFamily: 'Inter_700Bold',
  },
  wordChipMeaning: {
    fontSize: 10,
    marginTop: 2,
    fontFamily: 'Inter_400Regular',
  },
});
