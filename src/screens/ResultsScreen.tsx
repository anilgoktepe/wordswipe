import React, { useRef, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  Animated,
  ScrollView,
  Alert,
  Dimensions,
  Linking,
  Platform,
} from 'react-native';
import { useApp } from '../context/AppContext';
import { getLocalWords, getEffectiveVocab } from '../services/vocabularyService';
import { Button } from '../components/Button';
import { BrandSurface } from '../components/BrandSurface';
import { AdBanner } from '../components/AdBanner';
import { getTheme, brand, spacing, radius, typography, motion } from '../utils/theme';
import { BANNER_UNIT_ID } from '../config/adConfig';
import { adBreakAllowed, adFreeSession, bannerAllowed, canRequestAd, resultsExitEndsFirstSession, type SessionFocus } from '../utils/adPolicy';
import { ConfettiEffect } from '../components/ConfettiEffect';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { hapticSuccess } from '../utils/haptics';
import { adConsent } from '../services/adConsent';
import { shouldOfferReminderAfterSession } from '../utils/reminderPlan';
import { useInterstitialAd } from '../hooks/useInterstitialAd';
import { isSavedLessonKind, type LessonKind } from '../utils/activeLesson';
import { requestReminderPermission } from '../services/streakNotification';
import { pickPracticeWords } from '../utils/practiceQuiz';
import { t } from '../i18n/strings';

const { width } = Dimensions.get('window');
const vocabulary = getLocalWords();

// Based on the first-attempt rate; never shames, always points to the next step.
const motivationalMessages = [
  { min: 90, text: 'Çok güzel bir tur. Böyle devam!' },
  { min: 70, text: 'İyi gidiyorsun. Düzenli tekrar işe yarar.' },
  { min: 50, text: 'İyi bir başlangıç. Yanlış bildiklerini birlikte tekrar edebilirsin.' },
  { min: 0, text: 'Yeni kelimeler en çok tekrarla yerleşir. İstersen yanlışlarını hemen bir daha çalış.' },
];

const MAX_WRONG_CHIPS = 6;

const RING_SIZE = 148;
const RING_STROKE = 12;

/**
 * The first-attempt rate as a ring, drawn with views only (no SVG dependency):
 * each half of the ring is a half-circle rotated into a half-width clip.
 * Decorative — the surrounding block carries the spoken value.
 */
const FirstAttemptRing: React.FC<{ percent: number }> = ({ percent }) => {
  const deg = Math.max(0, Math.min(100, percent)) * 3.6;
  const half = RING_SIZE / 2;
  const circle = {
    width: RING_SIZE, height: RING_SIZE, borderRadius: half,
    borderWidth: RING_STROKE, borderColor: brand.onBrand,
  };
  return (
    <View style={{ width: RING_SIZE, height: RING_SIZE }}>
      <View style={[circle, { position: 'absolute', borderColor: brand.tint }]} />
      {/* 0–180°: the left half-ring, rotated clockwise into the right clip */}
      <View style={{ position: 'absolute', left: half, width: half, height: RING_SIZE, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: -half, width: RING_SIZE, height: RING_SIZE, transform: [{ rotate: `${Math.min(deg, 180)}deg` }] }}>
          <View style={{ width: half, height: RING_SIZE, overflow: 'hidden' }}>
            <View style={circle} />
          </View>
        </View>
      </View>
      {/* 180–360°: the right half-ring, rotated clockwise into the left clip */}
      {deg > 180 && (
        <View style={{ position: 'absolute', left: 0, width: half, height: RING_SIZE, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, width: RING_SIZE, height: RING_SIZE, transform: [{ rotate: `${deg - 180}deg` }] }}>
            <View style={{ position: 'absolute', left: half, width: half, height: RING_SIZE, overflow: 'hidden' }}>
              <View style={[circle, { marginLeft: -half }]} />
            </View>
          </View>
        </View>
      )}
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={ringStyles.percent} maxFontSizeMultiplier={1.2}>%{percent}</Text>
      </View>
    </View>
  );
};

const ringStyles = StyleSheet.create({
  percent: {
    ...typography.h1,
    fontSize: 36,
    lineHeight: 42,
    color: brand.onBrand,
  },
});

interface Props {
  navigation: any;
  route?: { params?: { kind?: LessonKind; focus?: SessionFocus; replay?: 'quiz' } };
}

export const ResultsScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const effectiveVocab = getEffectiveVocab(vocabulary, state.customWords);
  const theme = getTheme(state.darkMode);

  const results = state.sessionResults;
  const correct = results?.correct ?? 0;
  const incorrect = results?.incorrect ?? 0;
  const total = correct + incorrect;
  const successRate = total > 0 ? Math.round((correct / total) * 100) : 0;

  const message =
    motivationalMessages.find(m => successRate >= m.min)?.text ??
    motivationalMessages[motivationalMessages.length - 1].text;

  // ── Ad eligibility ──────────────────────────────────────────────────────────
  // Frozen in a ref at mount so the banner stays visible for the entire screen
  // visit even after RECORD_AD_SHOWN increments dailyBannersShown and triggers a
  // re-render (which would otherwise recompute the condition to false, causing
  // the banner to flash and disappear on the 2nd eligible visit of the day).
  // No consent, no banner unit or ads off in this build → no banner and no
  // counted impression.  The first session's Results and an ad-free session's
  // Results (a redo, Zorlu Kelimeler) are not an ad break (utils/adPolicy).
  const isRedo = route?.params?.kind === 'redo';
  const adFree = adFreeSession(route?.params);
  const firstSessionAtMount = useRef(state.firstSessionComplete).current;
  const adBreak = useRef(
    adBreakAllowed({ isPremium: state.isPremium, firstSessionComplete: firstSessionAtMount, redo: adFree }),
  ).current;
  const shouldShowAd = useRef(
    bannerAllowed({ adBreak, bannersShownToday: state.dailyBannersShown })
      && canRequestAd({ unitId: BANNER_UNIT_ID, isPremium: state.isPremium, adsAllowed: adConsent.allowed() }),
  ).current;
  // The interstitial comes when Results is left for Home — not inside a lesson.
  const { showInterstitial } = useInterstitialAd(adBreak);

  // Leaving the first session's Results ends the first session — unless it is
  // left into a redo: from then on ads, the consent form and Premium prompts
  // may appear.
  const exitRef = useRef<'home' | 'redo'>('home');
  useEffect(() => {
    return () => { if (resultsExitEndsFirstSession(exitRef.current)) dispatch({ type: 'COMPLETE_FIRST_SESSION' }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const adRecorded = useRef(false);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();
  const [confettiVisible, setConfettiVisible] = useState(false);

  // Session XP is frozen at mount: leaving for Sentence Builder and coming back
  // must not fold its XP into "Bu testte kazanılan".
  const xpBefore = results?.xpBefore;
  const sessionXp = useRef(
    xpBefore === undefined ? null : Math.max(0, state.xp - xpBefore),
  ).current;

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

  useEffect(() => {
    // Fire confetti + haptic once the screen settles on good scores (>=50%)
    let confettiTimer: ReturnType<typeof setTimeout> | null = null;
    if (successRate >= 50) {
      confettiTimer = setTimeout(() => {
        setConfettiVisible(true);
        hapticSuccess();
      }, 750);
    }
    return () => {
      if (confettiTimer) clearTimeout(confettiTimer);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Record the banner impression exactly once per screen visit (banner cap only)
  useEffect(() => {
    if (shouldShowAd && !adRecorded.current) {
      adRecorded.current = true;
      dispatch({ type: 'RECORD_AD_SHOWN', format: 'banner' });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // §5: the daily reminder is offered once, here — from the second session
  // on, never on the first Results or after a redo, never at launch.  Either
  // answer is final; Settings can change it.
  useEffect(() => {
    if (Platform.OS === 'web' || total === 0
      || !shouldOfferReminderAfterSession(state.reminder, { firstSessionComplete: firstSessionAtMount, redo: isRedo })) return;
    const timer = setTimeout(() => {
      const time = `${String(state.reminder.hour).padStart(2, '0')}:${String(state.reminder.minute).padStart(2, '0')}`;
      Alert.alert(
        'Günlük hatırlatma',
        `Günde en fazla bir hatırlatma gönderelim mi (saat ${time})? O gün çalıştıysan gelmez. Saati Ayarlar'dan değiştirebilirsin.`,
        [
          { text: 'Şimdi değil', style: 'cancel', onPress: () => dispatch({ type: 'SET_REMINDER', patch: { prompted: true } }) },
          {
            text: 'Hatırlat',
            onPress: async () => {
              const permission = await requestReminderPermission();
              dispatch({ type: 'SET_REMINDER', patch: { prompted: true, enabled: permission === 'granted' } });
              if (permission === 'denied') {
                Alert.alert(
                  'Bildirimler kapalı',
                  "Hatırlatma için iPhone Ayarları'nda WordSwipe bildirimlerine izin verebilirsin.",
                  [{ text: 'Tamam', style: 'cancel' }, { text: 'Ayarları Aç', onPress: () => { Linking.openSettings().catch(() => {}); } }],
                );
              }
            },
          },
        ],
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The full redo is free for everyone (WordSwipe Global, decision
  // 2026-12-15: no rewarded ad in front of learning).  adPolicy.fullRedoOffer
  // and the rewarded flow stay in code, unused here.

  // ── Navigation helpers ──────────────────────────────────────────────────────
  // Extracted so the ad callback and the premium (ad-free) path share identical logic.

  const _execRetry = () => {
    dispatch({ type: 'SET_SESSION_WORDS', words: state.sessionWords });
    dispatch({ type: 'SET_SESSION_RESULTS', results: null });
    // A redo session: no daily right, not saved, no streak bonus (A1 / A10).
    exitRef.current = 'redo';
    navigation.replace('Flashcard', { kind: 'redo' });
  };

  const _execRetryWrong = () => {
    // Look up wrong words directly from vocabulary — no dependency on isDifficult flag.
    const wrongWords = effectiveVocab.filter(w => results?.wrongWordIds?.includes(w.id));
    if (wrongWords.length === 0) return;
    dispatch({ type: 'SET_SESSION_WORDS', words: wrongWords });
    dispatch({ type: 'SET_SESSION_RESULTS', results: null });
    // A redo session: no daily right, not saved, no streak bonus (A1 / A10).
    exitRef.current = 'redo';
    navigation.replace('Flashcard', { kind: 'redo' });
  };

  // ── Public handlers ─────────────────────────────────────────────────────────

  const handleRetry = () => _execRetry();

  // A standalone quiz (Home → Quiz) replays as a new quiz, as often as wanted.
  const replayQuiz = route?.params?.replay === 'quiz';
  const handleNewQuiz = () => {
    const words = pickPracticeWords(vocabulary, { level: state.level, wordProgress: state.wordProgress });
    if (words.length < 4) {
      Alert.alert(t('quiz.notEnough'), t('quiz.notEnoughBody'), [{ text: 'Tamam' }]);
      return;
    }
    dispatch({ type: 'SET_SESSION_WORDS', words });
    dispatch({ type: 'SET_SESSION_RESULTS', results: null });
    navigation.replace('Quiz', { source: 'practice' });
  };

  // Devam Et: the natural break for the interstitial (only at an ad break,
  // see adBreak); Home opens when it is closed.  No gate — always works.
  const leavingRef = useRef(false);
  const handleNewLesson = async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    await showInterstitial();
    dispatch({ type: 'SET_SESSION_RESULTS', results: null });
    navigation.replace('Main');
  };

  // Wrong-words redo: no rewarded ad for Free or Premium (decision 2026-12-06).
  // Same redo session as before: no daily right, not saved, no streak bonus.
  const handleRetryWrong = () => _execRetryWrong();


  const wrongCount = results?.wrongWordIds.length ?? 0;
  const wrongWords = effectiveVocab.filter(w => results?.wrongWordIds?.includes(w.id));

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Animated.View style={{ opacity: fadeAnim }}>
            <Text style={[styles.heading, { color: theme.text }]} accessibilityRole="header">
              Test tamamlandı
            </Text>

            {/* First-attempt result — the real rate, as a ring on the brand surface */}
            <BrandSurface style={styles.summary}>
              <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={`İlk denemede doğru: yüzde ${successRate}. ${correct} doğru, ${incorrect} yanlış.`}
                style={styles.summaryInner}
              >
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <FirstAttemptRing percent={successRate} />
                </View>
                <Text style={styles.summaryLabel}>İlk denemede doğru</Text>
                <View style={styles.countRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <View style={styles.countChip}>
                    <Ionicons name="checkmark-circle" size={18} color={brand.onBrand} />
                    <Text style={styles.countText} maxFontSizeMultiplier={1.4}>{correct} doğru</Text>
                  </View>
                  <View style={styles.countChip}>
                    <Ionicons name="close-circle" size={18} color={brand.onBrand} />
                    <Text style={styles.countText} maxFontSizeMultiplier={1.4}>{incorrect} yanlış</Text>
                  </View>
                </View>
              </View>
            </BrandSurface>

            <Text style={[styles.message, { color: theme.text }]}>{message}</Text>

            {/* Session XP */}
            {sessionXp !== null && (
              <View style={styles.xpBlock}>
                <View
                  style={[styles.xpRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={`Bu testte kazanılan: ${sessionXp} puan`}
                >
                  <Ionicons name="star" size={22} color={theme.xp} />
                  <Text style={[styles.xpLabel, { color: theme.text }]}>Bu testte kazanılan</Text>
                  <Text style={[styles.xpValue, { color: theme.text }]}>{sessionXp} puan</Text>
                </View>
                {sessionXp === 0 && correct > 0 && (
                  <Text style={[styles.note, { color: theme.textSecondary }]}>
                    Bu kelimelerin puanı bugün zaten alındı.
                  </Text>
                )}
              </View>
            )}

            {/* Policy A */}
            {incorrect > 0 && (
              <View style={styles.noteRow}>
                <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} style={styles.noteIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                <Text style={[styles.note, styles.noteFlex, { color: theme.textSecondary }]}>
                  Yanlıştan sonra bulduğun doğru cevaplar puan kazandırmaz ve üst üste doğru sayılmaz.
                </Text>
              </View>
            )}

            {/* Wrong words */}
            {wrongCount > 0 && (
              <View style={styles.wrongBlock}>
                <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                  Yanlış bildiklerin ({wrongCount})
                </Text>
                <View style={styles.chips}>
                  {wrongWords.slice(0, MAX_WRONG_CHIPS).map(w => (
                    <View key={w.id} style={[styles.wordChip, { backgroundColor: theme.surfaceSecondary }]}>
                      <Text style={[styles.wordChipText, { color: theme.text }]}>{w.word}</Text>
                    </View>
                  ))}
                  {wrongWords.length > MAX_WRONG_CHIPS && (
                    <View style={[styles.wordChip, { backgroundColor: theme.surfaceSecondary }]}>
                      <Text style={[styles.wordChipText, { color: theme.textSecondary }]}>
                        +{wrongWords.length - MAX_WRONG_CHIPS}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Next step: one filled primary; every other path is a quiet ghost button */}
            <View style={styles.buttons}>
              <Button
                title="Devam Et"
                onPress={handleNewLesson}
                theme={theme}
                size="lg"
                icon={<Ionicons name="arrow-forward" size={18} color={theme.onPrimary} />}
              />
              {wrongCount > 0 && (
                <Button
                  title={`Yanlışlarını Yeniden Çalış (${wrongCount})`}
                  onPress={handleRetryWrong}
                  variant="ghost"
                  theme={theme}
                  size="md"
                />
              )}
              {replayQuiz && (
                <Button
                  title={t('results.newQuiz')}
                  onPress={handleNewQuiz}
                  variant="ghost"
                  theme={theme}
                  size="md"
                />
              )}
              {/* Extra practice — free for everyone, no ad (2026-12-15).  Only a
                  lesson quiz is a lesson; any other quiz offers its words as cards. */}
              <Button
                title={isSavedLessonKind(route?.params?.kind) ? 'Dersi Yeniden Çalış' : t('results.studyCards')}
                onPress={handleRetry}
                variant="ghost"
                theme={theme}
                size="md"
              />
            </View>

            {/* Ad banner — free users only, max 2 per day */}
            {shouldShowAd && (
              <View style={styles.adWrap}>
                <AdBanner darkMode={state.darkMode} />
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </SafeAreaView>

      {/* Confetti burst — shown once after entrance on good scores (≥50%) */}
      <ConfettiEffect visible={confettiVisible} />
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: spacing.md + 4,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  heading: {
    ...typography.h2,
    marginBottom: spacing.md,
  },
  summary: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
  },
  summaryInner: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  summaryLabel: {
    ...typography.bodyBold,
    color: brand.onBrand,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  countRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: brand.tint,
  },
  countText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
    color: brand.onBrand,
  },
  message: {
    ...typography.h4,
    marginTop: spacing.lg,
  },
  xpBlock: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  xpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  xpLabel: {
    ...typography.body,
    flex: 1,
  },
  xpValue: {
    ...typography.bodyBold,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.md,
  },
  noteIcon: {
    marginRight: spacing.sm,
    marginTop: 1,
  },
  noteFlex: {
    flex: 1,
  },
  note: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
  },
  wrongBlock: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.bodyBold,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  wordChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  wordChipText: {
    ...typography.bodyBold,
    fontSize: 14,
    lineHeight: 19,
  },
  buttons: {
    marginTop: spacing.xl,
    gap: spacing.sm,
    alignItems: 'stretch',
  },
  adWrap: {
    marginTop: spacing.lg,
  },
});
