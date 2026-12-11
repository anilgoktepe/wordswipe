import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Dimensions,
  Animated,
  ActivityIndicator,
  Alert,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { Button } from '../components/Button';
import { ActionRow } from '../components/ActionRow';
import { ProgressBar } from '../components/ProgressBar';
import { Notice } from '../components/Notice';
import { BrandSurface } from '../components/BrandSurface';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { getLocalWords, getEffectiveVocab } from '../services/vocabularyService';
import { countMet, countKnownCorrect } from '../utils/progressStats';
import { getTheme, toneColors, brand, spacing, radius, typography, minTouch, motion } from '../utils/theme';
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

export const HomeScreen: React.FC<Props> = ({ navigation }) => {
  useIsFocused();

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
  const goal = dailyGoal(state);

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

  const goalComplete = goal.complete;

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
    : primary === 'difficult' ? 'barbell-outline'
    : primary === 'sentence' ? 'create-outline'
    : 'refresh';
  const ctaPress =
    primary === 'resume' ? handleResumeLesson
    : primary === 'review' || primary === 'practice' ? handleReviewWords
    : primary === 'difficult' ? handleDifficultWords
    : primary === 'sentence' ? () => navigation.navigate('SentenceBuilder')
    : handleStartLesson;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
        >
          <Animated.View style={{ opacity: fadeAnim }}>
            <View style={styles.body}>
              {/* ── Brand status: greeting, streak / XP, daily goal (real data only) ── */}
              <BrandSurface style={styles.hero}>
                <View style={styles.heroTop}>
                  <View style={styles.heroTitleBlock}>
                    {/* One line, shrunk at large text sizes (same rule as ScreenHeader).
                        The line box does not shrink with the glyphs: a fixed, scaled
                        lineHeight left ~70 pt of empty brand field above the greeting
                        at the largest size (measured on SE).  heroTitle drops the
                        fixed lineHeight and the cap bounds the box. */}
                    <Text
                      accessibilityRole="header"
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.5}
                      maxFontSizeMultiplier={2}
                      style={styles.heroTitle}
                    >
                      {greeting()}
                    </Text>
                    {state.level ? (
                      <Text style={styles.heroSubtitle}>{levelLabels[state.level]}</Text>
                    ) : null}
                  </View>
                  <View style={styles.logoBadge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Image source={require('../../assets/header-logo.png')} style={styles.logoImage} />
                  </View>
                </View>

                {isNewUser && goal.done === 0 ? (
                  <Text style={styles.heroWelcome}>
                    Hoş geldin. İlk dersinden sonra günlük hedefin, serin ve puanların burada görünecek.
                  </Text>
                ) : (
                  <View style={styles.chipRow}>
                    <View accessible accessibilityRole="text" accessibilityLabel={`Çalışma serisi: ${state.streak} gün`} style={styles.chip}>
                      <Ionicons name="flame" size={16} color={brand.streak} />
                      <Text style={styles.chipText} maxFontSizeMultiplier={1.4}>{state.streak} gün seri</Text>
                    </View>
                    <View accessible accessibilityRole="text" accessibilityLabel={`Toplam puan: ${state.xp}`} style={styles.chip}>
                      <Ionicons name="star" size={16} color={brand.xp} />
                      <Text style={styles.chipText} maxFontSizeMultiplier={1.4}>{state.xp} puan</Text>
                    </View>
                  </View>
                )}

                {/* ── Daily goal ── */}
                <View style={styles.goalBlock}>
                  <View style={styles.goalHeader} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <View style={styles.goalDone}>
                      {goalComplete && <Ionicons name="checkmark-circle" size={20} color={brand.onBrand} />}
                      <Text style={styles.goalTitle}>{goalComplete ? 'Bugünkü hedef tamam' : 'Günlük hedef'}</Text>
                    </View>
                    <Text style={styles.goalValue}>{goal.done} / {goal.target} ders</Text>
                  </View>
                  <ProgressBar
                    value={goal.done}
                    max={goal.target}
                    theme={theme}
                    color={brand.onBrand}
                    style={{ backgroundColor: brand.tint }}
                    accessibilityLabel="Günlük hedef"
                    valueText={`${goal.done} / ${goal.target} ders${goalComplete ? ', hedef tamam' : ''}`}
                  />
                  <Text style={styles.goalNote}>
                    Bitirdiğin her ders sayılır, yanlışların olsa bile.
                  </Text>
                </View>
              </BrandSurface>

              {/* ── Returning after a break ── */}
              {isReturning && (
                <Notice
                  tone="info"
                  icon="hand-right-outline"
                  theme={theme}
                  style={{ marginTop: spacing.md }}
                  message={dueCount > 0
                    ? `Yeniden hoş geldin — ${dueCount} kelimenin tekrarı birikti`
                    : 'Yeniden hoş geldin'}
                />
              )}

              {/* ── Today's free lessons done: celebrate, then practise ── */}
              {lessonLocked && (
                <Notice
                  tone="success"
                  icon="checkmark-circle-outline"
                  theme={theme}
                  style={{ marginTop: spacing.md }}
                  message={primary === 'none'
                    ? 'Bugünkü derslerin tamam! Yarın yeni kelimeler seni bekliyor.'
                    : 'Bugünkü derslerin tamam! Şimdi pratikle tekrar edebilirsin.'}
                />
              )}

              {/* ── Primary action ── */}
              {primary !== 'none' && (
                <View style={styles.cta}>
                  <Text style={[styles.ctaSubtitle, { color: theme.textSecondary }]}>{ctaSubtitle}</Text>
                  <Button
                    title={ctaTitle}
                    onPress={ctaPress}
                    theme={theme}
                    size="lg"
                    icon={<Ionicons name={ctaIcon} size={20} color={theme.onPrimary} />}
                  />
                </View>
              )}

              {/* ── Bonus +5 words rewarded ad (free users, after base session) ── */}
              {canOfferLessonBonusAd && !bonusUnavailable && !bonusAdLoading && (
                <TouchableOpacity
                  onPress={handleBonusWordsAd}
                  style={styles.textButton}
                  accessibilityRole="button"
                  accessibilityLabel={rewardedLabel('+5 Bonus Kelime', isPremium)}
                >
                  <Ionicons name="play-circle-outline" size={18} color={theme.primary} />
                  <Text style={[styles.textButtonText, { color: theme.primary }]}>{rewardedLabel('+5 Bonus Kelime', isPremium)}</Text>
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

              {/* ── Premium: a quiet secondary link once today's lessons are used ── */}
              {lessonLocked && showPremiumPrompts && (
                <TouchableOpacity
                  onPress={() => navigation.navigate('Premium')}
                  style={styles.textButton}
                  accessibilityRole="button"
                  accessibilityLabel="Premium'la günde istediğin kadar ders"
                >
                  <Ionicons name="star-outline" size={14} color={theme.textSecondary} />
                  <Text style={[styles.quietLine, { color: theme.textSecondary }]}>
                    Premium'la günde istediğin kadar ders
                  </Text>
                </TouchableOpacity>
              )}

              {/* ── Lesson size ── */}
              {cappedDailyWords.length > 0 && (isPremium ? (
                <View style={styles.sizeBlock}>
                  <Text style={[styles.sizeLabel, { color: theme.textSecondary }]}>Ders büyüklüğü</Text>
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
              ) : showPremiumPrompts && !lessonLocked && (
                <TouchableOpacity
                  onPress={openLessonSizeGate}
                  style={styles.textButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Ders: ${FREE_SESSION_CAP} kelime. 8 ile 20 kelimelik dersler Premium'da`}
                >
                  <Ionicons name="lock-closed-outline" size={14} color={theme.textSecondary} />
                  <Text style={[styles.quietLine, { color: theme.textSecondary }]}>
                    Ders: {FREE_SESSION_CAP} kelime · 8–20 kelimelik dersler Premium'da
                  </Text>
                </TouchableOpacity>
              ))}

              {/* ── Secondary actions ── */}
              <View style={styles.rows}>
                {primary !== 'lesson' && !lessonLocked && cappedDailyWords.length > 0
                  && !(primary === 'resume' && !isPremium) && (
                  <ActionRow
                    icon="book-outline"
                    title="Derse Başla"
                    subtitle={`${cappedDailyWords.length} yeni kelime`}
                    onPress={handleStartLesson}
                    theme={theme}
                  />
                )}

                {primary !== 'review' && primary !== 'practice' && (
                  reviewQueue.mode === 'none'
                    ? (reviewQueue.poolSize > 0 && (
                      <View style={styles.calmLine} accessible>
                        <Ionicons name="checkmark-circle-outline" size={18} color={theme.textSecondary} />
                        <Text style={[styles.calmLineText, { color: theme.textSecondary }]}>
                          Tekrar Et: {reviewSubtitle(reviewQueue)}
                        </Text>
                      </View>
                    ))
                    : (
                      <ActionRow
                        icon="refresh"
                        title="Tekrar Et"
                        subtitle={reviewSubtitle(reviewQueue)}
                        badge={dueCount > 0 ? dueCount : undefined}
                        onPress={handleReviewWords}
                        theme={theme}
                      />
                    )
                )}

                {primary === 'difficult' ? null : difficultWords.length > 0 ? (
                  <ActionRow
                    icon="barbell-outline"
                    title="Zorlu Kelimeler"
                    subtitle={`Teste gir · ${difficultWords.slice(0, 3).map(w => w.word).join(', ')}${difficultWords.length > 3 ? ` +${difficultWords.length - 3}` : ''}`}
                    badge={difficultWords.length}
                    tone="warning"
                    onPress={handleDifficultWords}
                    theme={theme}
                  />
                ) : !isNewUser && (
                  <View style={styles.calmLine} accessible>
                    <Ionicons name="checkmark-circle-outline" size={18} color={theme.textSecondary} />
                    <Text style={[styles.calmLineText, { color: theme.textSecondary }]}>
                      Zorlu kelimeler: Şu an zorlu kelimen yok
                    </Text>
                  </View>
                )}

                {!isNewUser && (
                  <ActionRow
                    icon="library-outline"
                    title="Kelime Havuzu"
                    subtitle="Kelimelerini aşamalarına göre gör"
                    tone="neutral"
                    onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'all' })}
                    theme={theme}
                  />
                )}

                {primary !== 'sentence' && (
                <ActionRow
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
                />
                )}
              </View>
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
  logoBadge: { width: 44, height: 44, borderRadius: 14, overflow: 'hidden' },
  logoImage: { width: 44, height: 44 },

  /* Brand status block */
  hero: {
    marginTop: spacing.sm,
    padding: spacing.md + 4,
    gap: spacing.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroTitleBlock: { flex: 1 },
  heroTitle: {
    ...typography.h2,
    lineHeight: undefined,
    color: brand.onBrand,
  },
  heroSubtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
    color: brand.onBrandSecondary,
    marginTop: 2,
  },
  heroWelcome: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: brand.onBrandSecondary,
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
    backgroundColor: brand.tint,
  },
  chipText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
    color: brand.onBrand,
  },

  /* Daily goal (inside the brand block) */
  goalBlock: {
    gap: spacing.sm,
  },
  // Wraps instead of squeezing: at the largest text sizes "Günlük hedef" and the
  // count do not fit on one line, and without wrap the title broke mid-word.
  goalHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  goalDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  // The title wraps between words at large text sizes; the count then takes
  // its own line instead of going off-screen.
  goalTitle: {
    ...typography.bodyBold,
    color: brand.onBrand,
    flexShrink: 1,
  },
  goalValue: {
    ...typography.bodyBold,
    color: brand.onBrand,
  },
  goalNote: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
    color: brand.onBrandSecondary,
  },

  /* Primary action */
  cta: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  ctaSubtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
  },

  /* Quiet text buttons and lines */
  textButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: minTouch,
    marginTop: spacing.xs,
  },
  textButtonText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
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
    marginTop: spacing.xs,
  },
  bonusActiveText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
  },

  /* Lesson size (Premium) */
  sizeBlock: {
    marginTop: spacing.md,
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

  /* Secondary rows */
  rows: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  calmLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  calmLineText: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
    flex: 1,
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
