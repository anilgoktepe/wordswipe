import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  ActivityIndicator,
  Linking,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { getLocalWords, getEffectiveVocab, Word } from '../services/vocabularyService';
import { analyzeSentenceLocal, LocalAnalysisResult, toLocalAnalysisSummary } from '../services/sentenceAnalysisService';
import { decideCorrectionDisplay, CorrectionDisplay } from '../utils/correctionDisplay';
import { decideSentenceReward, sentenceSrsAction } from '../utils/sentenceReward';
import {
  analyzeSentenceDetailed,
  DetailedAnalysisResult,
  LocalAnalysisSummary,
  newAttemptId,
  PaidAiDenial,
  PaidAiDeniedError,
} from '../services/detailedAnalysisService';
import { clearSession, paidAiSession } from '../services/entitlementService';
import { PREMIUM_DEMO_EXAMPLES } from '../data/premiumDemoExamples';
import { PRIVACY_POLICY_URL } from '../config/legalLinks';
import { getTheme, spacing, radius, typography, shadows } from '../utils/theme';
import { FREE_SENTENCE_SESSION_CAP } from '../utils/monetization';
import { AiConsentModal } from '../components/MonetizationModals';

const vocabulary = getLocalWords();

/** Versioned: a new consent text needs a new key so it is asked again. */
const AI_CONSENT_KEY = '@wordswipe_ai_consent_v1';

/** Local date/time the daily Premium quota resets (server sends UTC ISO). */
function formatResetTime(resetAt: string | null): string | null {
  const ms = resetAt ? Date.parse(resetAt) : NaN;
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

// Premium users get the entire learned-word pool — no cap applied.

interface Props {
  navigation: any;
  route?: { params?: { wordIds?: number[] } };
  onBack?: () => void;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Builds a queue of up to `max` learned words for the session.
 * When pinned IDs are provided (e.g. from DifficultWordsScreen), uses only those (shuffled).
 * Otherwise prioritizes review-due words (nextReviewAt <= now) before not-yet-due ones.
 */
function buildQueue(
  vocab: Word[],
  learnedIds: number[],
  max: number,
  wordProgress: Record<number, { nextReviewAt: number }>,
  pinnedIds?: number[],
): Word[] {
  if (pinnedIds && pinnedIds.length > 0) {
    const pool = vocab.filter(w => pinnedIds.includes(w.id));
    return [...pool].sort(() => Math.random() - 0.5).slice(0, max);
  }

  const now  = Date.now();
  const pool = vocab.filter(w => learnedIds.includes(w.id));

  const due    = pool.filter(w => (wordProgress[w.id]?.nextReviewAt ?? 0) <= now);
  const notDue = pool.filter(w => (wordProgress[w.id]?.nextReviewAt ?? 0) > now);

  const shuffle = <T,>(arr: T[]): T[] => [...arr].sort(() => Math.random() - 0.5);

  return [...shuffle(due), ...shuffle(notDue)].slice(0, max);
}

// ─── Auto-AI trigger decision ──────────────────────────────────────────────────

function shouldAutoAnalyze(result: LocalAnalysisResult, sentence: string): boolean {
  if (!result.usedTargetWord) return false;
  if (sentence.trim().split(/\s+/).filter(Boolean).length < 4) return false;
  if (result.status !== 'fail') return true;
  return !!result.correctedSentence; // correctable error → AI adds value
}

// ─── Screen ────────────────────────────────────────────────────────────────────

export const SentenceBuilderScreen: React.FC<Props> = ({ navigation, route, onBack }) => {
  const goBack = onBack ?? (() => navigation.goBack());
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);

  const learnedIds  = state.learnedWordIds;
  const isPremium   = state.isPremium;
  const pinnedIds   = route?.params?.wordIds;

  // Free users: 5-word queue.  Premium users: full learned-word pool (unlimited).
  // Pinned sessions (from DifficultWords) always use the full pinned set.
  const sessionMax = pinnedIds && pinnedIds.length > 0
    ? pinnedIds.length
    : (isPremium ? learnedIds.length : FREE_SENTENCE_SESSION_CAP);

  // One-time queue built at mount — does not rebuild on re-render.
  const [queue]               = useState<Word[]>(() => buildQueue(getEffectiveVocab(vocabulary, state.customWords), learnedIds, sessionMax, state.wordProgress, pinnedIds));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sentence, setSentence]         = useState('');
  const [result, setResult]             = useState<LocalAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing]   = useState(false);
  const [totalXp, setTotalXp]           = useState(0);
  const [completed, setCompleted]       = useState(0); // words answered (valid)

  // ── Premium AI layer ─────────────────────────────────────────────────────────
  // Layer 1 (local) always runs first.  The detailed (paid) analysis is
  // Premium-only and gated on the server; a Free user never calls it.
  const [detailedResult, setDetailedResult]       = useState<DetailedAnalysisResult | null>(null);
  const [isDetailedAnalyzing, setIsDetailedAnalyzing] = useState(false);
  const [aiError, setAiError]                     = useState(false);
  // A coded server refusal for the current word (no fallback analysis shown).
  const [aiDenial, setAiDenial]                   = useState<PaidAiDenial | null>(null);
  // Daily Premium quota reached — kept for the rest of the session.
  const [quotaHit, setQuotaHit] = useState<{ limit: number | null; resetAt: string | null } | null>(null);
  const quotaActive = !!quotaHit && (!quotaHit.resetAt || Date.now() < Date.parse(quotaHit.resetAt));

  // ── AI consent (App Review 5.1.2(i)) ─────────────────────────────────────────
  // null while loading.  Asked automatically at most once per visit; after
  // "Şimdi değil" the analysis button asks again.
  const [aiConsent, setAiConsent]           = useState<boolean | null>(null);
  const [consentVisible, setConsentVisible] = useState(false);
  const consentAutoAsked = useRef(false);
  // One id per word card: a retry on the same card may be answered from the
  // server's short cache, a new card is always a new evaluation.  XP is still
  // awarded once per card, in handleNext.
  const attemptIdRef = useRef(newAttemptId());
  const settledResultRef = useRef<object | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(AI_CONSENT_KEY)
      .then(v => setAiConsent(v === 'accepted'))
      .catch(() => setAiConsent(false));
  }, []);

  // ── Free users: static example analysis ──────────────────────────────────────
  const [showDemo, setShowDemo]   = useState(false);
  const [demoIndex, setDemoIndex] = useState(0);
  const demo = PREMIUM_DEMO_EXAMPLES[demoIndex % PREMIUM_DEMO_EXAMPLES.length];
  // The example goes through the same correction gate as a real analysis.
  const demoCorrection = useMemo(() => {
    if (!showDemo) return null;
    const local = analyzeSentenceLocal({ targetWord: demo.targetWord, sentence: demo.sentence });
    const d = decideCorrectionDisplay({ sentence: demo.sentence, targetWord: demo.targetWord, local, detailed: demo.result });
    return { ...d, panelCorrected: d.panelCorrected ?? d.localCorrected };
  }, [showDemo, demo]);

  const currentWord = queue[currentIndex] ?? null;
  const isFinished  = currentIndex >= queue.length;

  // ── Effective result status ───────────────────────────────────────────────
  // Single source of truth for the entire result UI.
  //
  // Design contract:
  //   • Without detailed analysis: local result is authoritative.
  //   • With detailed analysis: take the WORSE of the two verdicts.
  //     – Detailed AI can downgrade (find errors local missed) → partial/fail.
  //     – Detailed AI can NOT upgrade a locally-detected grammar error to perfect.
  //     – Exception: if local failed only because the target word was absent and
  //       detailed confirms the word IS present, trust detailed's verdict.
  //
  //   perfect → green  (10 XP) — word used AND no structural errors
  //   partial → amber  ( 5 XP) — word used, verdict ACCEPTABLE (surface issues only: typo/punctuation)
  //           → red    ( 0 XP) — word used, verdict FLAWED (structural grammar/preposition error)
  //   fail    → red    ( 0 XP) — word missing / local grammar rule fired
  // Only a verified evaluation (real model response) may change the outcome;
  // a fallback result (backend fallback / client mock) is a quick check only.
  const verifiedDetail = detailedResult?.verified ? detailedResult : null;
  // XP / SRS decision — the same function awards XP in handleNext.
  const reward = result ? decideSentenceReward(result, detailedResult) : null;
  // Which corrections / alternatives / examples may be shown — every one is
  // checked by assessCorrection first (a wrong correction is worse than none).
  const correctionDisplay = result && currentWord
    ? decideCorrectionDisplay({ sentence, targetWord: currentWord.word, wordExample: currentWord.example, local: result, detailed: detailedResult })
    : null;

  const effectiveStatus: 'perfect' | 'partial' | 'fail' = (() => {
    if (!result) return 'fail'; // result card not shown yet — value unused
    if (!verifiedDetail) return result.status;

    // If local didn't detect the target word at all, trust the AI's verdict —
    // it may use better lemmatisation / word-family matching.
    if (!result.usedTargetWord) return verifiedDetail.status;

    // Local 'partial' (spelling-only or an unconfirmed structural suspicion) is
    // not a local verdict: it deferred to the detailed analysis, which decides.
    if (result.status === 'partial') return verifiedDetail.status;

    // Word was found locally: take the WORSE of the two statuses.
    // This prevents the AI from silencing an error the local engine caught.
    const rank = (s: 'perfect' | 'partial' | 'fail') =>
      s === 'perfect' ? 2 : s === 'partial' ? 1 : 0;
    const worse = Math.min(rank(result.status), rank(verifiedDetail.status));
    return (['fail', 'partial', 'perfect'] as const)[worse];
  })();

  // ── Display feedback ──────────────────────────────────────────────────────
  // Full feedback string — used by the AI panel's issue deduplication logic
  // (iss.messageTr !== displayFeedback) and as source for AI panel heading.
  // NOT shown directly in the local result card — see localVerdictText below.
  const displayFeedback: string = (() => {
    if (!result) return '';
    if (effectiveStatus === 'partial') {
      return detailedResult?.shortFeedbackTr
        ?? 'Kelimeyi doğru kullandın ama cümlede düzeltilmesi gereken bir nokta var.';
    }
    if (effectiveStatus === 'fail') {
      if (result.status === 'fail') return result.feedbackTr;
      return detailedResult?.shortFeedbackTr ?? result.feedbackTr;
    }
    return result.feedbackTr;
  })();

  // ── Local verdict text ────────────────────────────────────────────────────
  // Short, category-level message shown in the local result card.
  // Intentionally less detailed than displayFeedback so that the AI panel
  // provides clear additional value (full explanation, score, multi-issue list).
  const localVerdictText: string = (() => {
    if (!result) return '';
    // Local 'perfect' is a quick check, not a verification: no success wording
    // until a verified evaluation confirms it.
    if (effectiveStatus === 'perfect') return verifiedDetail ? result.feedbackTr : 'Hızlı kontrolde belirgin bir hata bulunmadı.';
    // Local partial with no detailed result yet: say exactly what local found
    // (a typo, or that the structure could not be confirmed).
    if (effectiveStatus === 'partial' && !verifiedDetail && result.status === 'partial') return result.feedbackTr;
    if (effectiveStatus === 'partial') return 'Kelimeyi kullandın ama düzeltilmesi gereken bir nokta var.';
    // fail — short category summary, no full rule explanation
    if (!result.usedTargetWord) {
      // typo_suspected: local engine already built a useful "did you mean X?" message
      if (result.targetWordMode === 'typo_suspected') return result.feedbackTr;
      return 'Hedef kelimeyi cümlende kullanmadın.';
    }
    // The rule's own explanation teaches what is wrong (the generic line did not).
    return result.feedbackTr || 'Cümlede dilbilgisi hatası var.';
  })();

  // Colour tokens for the result card.
  // When a detailed verdict is available, it is used as the primary signal
  // (FLAWED → red even if local status was partial/amber).
  // Falls back to effectiveStatus while AI is still loading or didn't run.
  const _verdict = verifiedDetail?.verdict ?? null;
  const statusColor = _verdict === 'PERFECT'    ? theme.correct
                    : _verdict === 'ACCEPTABLE' ? '#B45309'
                    : _verdict !== null         ? theme.incorrect      // FLAWED or REJECTED
                    : effectiveStatus === 'perfect' ? theme.primary        // unverified: neutral, not success green
                    : effectiveStatus === 'partial'  ? '#B45309'
                    :                                  theme.incorrect;
  const statusBg    = _verdict === 'PERFECT'    ? theme.correctLight
                    : _verdict === 'ACCEPTABLE' ? '#FEF3C7'
                    : _verdict !== null         ? theme.incorrectLight
                    : effectiveStatus === 'perfect' ? theme.primaryLight
                    : effectiveStatus === 'partial'  ? '#FEF3C7'
                    :                                  theme.incorrectLight;
  const statusBorder = _verdict === 'PERFECT'    ? theme.correct
                     : _verdict === 'ACCEPTABLE' ? '#F59E0B'
                     : _verdict !== null         ? theme.incorrect
                     : effectiveStatus === 'perfect' ? theme.primary
                     : effectiveStatus === 'partial'  ? '#F59E0B'
                     :                                  theme.incorrect;
  const statusIcon   = _verdict === 'PERFECT'    ? 'checkmark-circle'
                     : _verdict === 'ACCEPTABLE' ? 'warning'
                     : _verdict !== null         ? 'close-circle'
                     : effectiveStatus === 'perfect' ? 'information-circle'
                     : effectiveStatus === 'partial'  ? 'warning'
                     :                                  'close-circle';

  // ── Animations ──────────────────────────────────────────────────────────────
  const cardAnim    = useRef(new Animated.Value(0)).current;
  const resultAnim  = useRef(new Animated.Value(0)).current;
  const submitScale = useRef(new Animated.Value(1)).current;

  const springIn = (anim: Animated.Value) =>
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, tension: 60, friction: 7 }).start();

  // Re-animate the word card whenever the active word changes.
  useEffect(() => { cardAnim.setValue(0); springIn(cardAnim); }, [currentIndex]);
  useEffect(() => { if (result) { resultAnim.setValue(0); springIn(resultAnim); } }, [result]);

  const cardSlide = (anim: Animated.Value) => ({
    opacity: anim,
    transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
  });

  const onPressIn  = () => Animated.spring(submitScale, { toValue: 0.96, useNativeDriver: true, speed: 50, bounciness: 0 }).start();
  const onPressOut = () => Animated.spring(submitScale, { toValue: 1,    useNativeDriver: true, speed: 40, bounciness: 6 }).start();

  // ── Actions ─────────────────────────────────────────────────────────────────

  // Core AI runner — called by both auto-trigger (handleSubmit) and manual tap.
  // Premium only; the server enforces it again (entitlement + daily quota).
  const _runDetailedAnalysis = useCallback(async (localResult: LocalAnalysisResult) => {
    if (!isPremium || isDetailedAnalyzing || !currentWord) return;
    setAiError(false);
    setAiDenial(null);
    setIsDetailedAnalyzing(true);

    const localAnalysis: LocalAnalysisSummary = toLocalAnalysisSummary(localResult);

    try {
      const analysis = await analyzeSentenceDetailed({
        targetWord: currentWord.word,
        sentence,
        userLevel:  currentWord.level,
        localAnalysis,
        attemptId:  attemptIdRef.current,
      }, paidAiSession);
      setDetailedResult(analysis);
    } catch (err) {
      if (err instanceof PaidAiDeniedError) {
        const denial = err.denial;
        if (denial.kind === 'not_premium') {
          clearSession();
          dispatch({ type: 'SET_PREMIUM', isPremium: false });
        } else if (denial.kind === 'quota_exhausted') {
          setQuotaHit({ limit: denial.limit, resetAt: denial.resetAt });
        }
        setAiDenial(denial);
      } else {
        setAiError(true);
      }
    } finally {
      setIsDetailedAnalyzing(false);
    }
  }, [isPremium, currentWord, sentence, isDetailedAnalyzing, dispatch]);

  const handleSubmit = useCallback(() => {
    if (!sentence.trim() || isAnalyzing || !currentWord) return;

    setIsAnalyzing(true);
    setAiError(false);
    const analysis = analyzeSentenceLocal({ targetWord: currentWord.word, sentence });
    setResult(analysis);
    // XP is NOT awarded here. It is deferred to handleNext so that the detailed
    // analysis (if the user triggers it) can influence the final grade first.
    setIsAnalyzing(false);

    // Free: local quick check only — no paid call.
    if (isPremium && !quotaActive && shouldAutoAnalyze(analysis, sentence)) {
      if (aiConsent === true) {
        _runDetailedAnalysis(analysis);
      } else if (aiConsent === false && !consentAutoAsked.current) {
        consentAutoAsked.current = true;
        setConsentVisible(true);
      }
    }
  }, [sentence, currentWord, isAnalyzing, isPremium, quotaActive, aiConsent, _runDetailedAnalysis]);

  // ── "Detaylı AI Analizi Al" tap handler (Premium) ──────────────────────────
  const handleAiAnalysisTap = useCallback(() => {
    if (!result || isDetailedAnalyzing) return;
    if (aiConsent === true) {
      _runDetailedAnalysis(result);
    } else {
      setConsentVisible(true);
    }
  }, [result, isDetailedAnalyzing, aiConsent, _runDetailedAnalysis]);

  const handleConsentAccept = useCallback(() => {
    AsyncStorage.setItem(AI_CONSENT_KEY, 'accepted').catch(() => {});
    setAiConsent(true);
    setConsentVisible(false);
    if (result) _runDetailedAnalysis(result);
  }, [result, _runDetailedAnalysis]);

  const handleNext = useCallback(() => {
    // A double tap on "Sonraki" runs this twice with the same closure: settle
    // each result once (no second award, no skipped card).
    if (result && settledResultRef.current === result) return;
    settledResultRef.current = result;

    // ── Award XP from the VERIFIED evaluation only ───────────────────────────
    // Single award point for a word attempt (deferred so the detailed analysis
    // can finish first).  utils/sentenceReward decides: only a real model
    // evaluation earns XP and advances SRS; a local quick check, the backend
    // fallback, the client fallback and an exhausted free quota earn nothing.
    if (result) {
      const outcome = decideSentenceReward(result, detailedResult);
      if (outcome.xp > 0) {
        dispatch({ type: 'ADD_XP', amount: outcome.xp });
        setTotalXp(prev => prev + outcome.xp);
      }
      if (outcome.srs === 'advance') {
        setCompleted(prev => prev + 1);
        dispatch({ type: 'UPDATE_STREAK' });
      }
      // Verified success → 'use' evidence (the schedule moves only if due);
      // FLAWED / REJECTED / local fail → review pulled forward, not a failure;
      // unverified → SRS untouched (the sentence may well be correct).
      const srsAction = currentWord ? sentenceSrsAction(outcome, currentWord.id) : null;
      if (srsAction) dispatch(srsAction);
    }

    setSentence('');
    setResult(null);
    setDetailedResult(null);
    setAiError(false);
    setAiDenial(null);
    attemptIdRef.current = newAttemptId();
    setCurrentIndex(prev => prev + 1);
  }, [result, detailedResult, currentWord, dispatch]);

  const handleSkip = useCallback(() => {
    setSentence('');
    setResult(null);
    setDetailedResult(null);
    setAiError(false);
    setAiDenial(null);
    attemptIdRef.current = newAttemptId();
    setCurrentIndex(prev => prev + 1);
  }, []);

  const handleRetry = useCallback(() => {
    setResult(null);
    setDetailedResult(null);
    setAiError(false);
    setAiDenial(null);
  }, []);

  const handleRestart = useCallback(() => {
    // Navigate away and back to rebuild the queue fresh.
    navigation.replace('SentenceBuilder');
  }, [navigation]);

  // ── Empty state: no learned words ───────────────────────────────────────────
  if (learnedIds.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center', padding: spacing.lg }]}>
        <MaterialCommunityIcons name="book-open-variant" size={48} color={theme.textTertiary} style={{ marginBottom: spacing.md }} />
        <Text style={[typography.h3, { color: theme.text, textAlign: 'center', marginBottom: spacing.sm }]}>
          Henüz kelime öğrenmedin
        </Text>
        <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: spacing.xl }}>
          Önce bir ders tamamla ve kelimeleri öğren, sonra cümle kurma pratiği yap.
        </Text>
        <TouchableOpacity onPress={goBack} style={[styles.actionBtn, { backgroundColor: theme.primaryFill }]}>
          <Text style={styles.actionBtnText}>Geri Dön</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Finished state: all words in this session done ───────────────────────────
  if (isFinished) {
    const didComplete = completed > 0;
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SafeAreaView style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg }}>
          <LinearGradient colors={['#6C63FF20', '#9B5CF610']} style={StyleSheet.absoluteFillObject} />

          {didComplete ? (
            <Ionicons name="trophy" size={64} color="#F59E0B" style={{ marginBottom: spacing.lg }} />
          ) : (
            <Ionicons name="book-outline" size={64} color={theme.textTertiary} style={{ marginBottom: spacing.lg }} />
          )}

          <Text style={[typography.h2, { color: theme.text, textAlign: 'center', marginBottom: spacing.sm }]}>
            {didComplete ? 'Oturum Tamamlandı!' : 'Oturum Bitti'}
          </Text>
          <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: spacing.xl, fontSize: 15 }}>
            {didComplete
              ? `${queue.length} kelimeden ${completed} tanesini başarıyla cümlede kullandın.`
              : 'Henüz cümle kurmadın. Hazır olduğunda tekrar deneyebilirsin.'}
          </Text>

          {didComplete && totalXp > 0 && (
            <View style={[styles.xpSummary, { backgroundColor: theme.primaryLight }]}>
              <Ionicons name="star" size={20} color={theme.primary} />
              <Text style={[styles.xpSummaryText, { color: theme.primary }]}>+{totalXp} puan kazandın!</Text>
            </View>
          )}

          <View style={styles.finishActions}>
            <TouchableOpacity
              onPress={handleRestart}
              style={[styles.finishBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
            >
              <Ionicons name="refresh" size={16} color={theme.text} style={{ marginRight: 6 }} />
              <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>Tekrar Başla</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={goBack} style={[styles.finishBtnGradient, { overflow: 'hidden' }]}>
              <LinearGradient colors={['#6C63FF', '#9B5CF6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFillObject} />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>Ana Sayfa</Text>
              <Ionicons name="home" size={16} color="#fff" style={{ marginLeft: 6 }} />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  // ── Main UI ─────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* ── Header ── */}
          <LinearGradient
            colors={['#6C63FF', '#9B5CF6']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={styles.header}
          >
            <TouchableOpacity onPress={goBack} style={styles.headerBackBtn}>
              <Ionicons name="arrow-back" size={22} color="#fff" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.headerTitle}>Cümle Kur</Text>
                <MaterialCommunityIcons name="pencil" size={16} color="rgba(255,255,255,0.9)" style={{ marginLeft: 6 }} />
              </View>
              <Text style={styles.headerSub}>Kelimeyi bir cümlede kullan</Text>
            </View>
            {/* Progress counter */}
            <View style={styles.progressBadge}>
              <Text style={styles.progressBadgeText}>{currentIndex + 1} / {queue.length}</Text>
            </View>
          </LinearGradient>

          {/* XP running total — hidden while a result is on screen to avoid
              confusion with the current word's inline XP badge */}
          {totalXp > 0 && !result && (
            <View style={[styles.xpBar, { backgroundColor: theme.primaryLight }]}>
              <Ionicons name="star" size={13} color={theme.primary} />
              <Text style={[styles.xpBarText, { color: theme.primary }]}>+{totalXp} puan</Text>
            </View>
          )}

          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* ── Word card ── */}
            <Animated.View style={cardSlide(cardAnim)}>
              <View style={[styles.wordCard, { backgroundColor: theme.surface, ...shadows.lg }]}>
                <LinearGradient colors={['#6C63FF18', '#9B5CF618']} style={StyleSheet.absoluteFillObject} />

                <Text style={[styles.wordCardLabel, { color: theme.textTertiary }]}>
                  BU KELİMEYİ KULLAN
                </Text>

                {/* The word — large, central focus */}
                <Text style={[styles.wordText, { color: theme.text }]}>
                  {currentWord?.word}
                </Text>

                {/* Translation */}
                <View style={[styles.translationPill, { backgroundColor: theme.primaryLight }]}>
                  <Text style={[styles.translationText, { color: theme.primary }]}>
                    {currentWord?.translation}
                  </Text>
                </View>

                {/* Example sentence hint (collapsed under result) */}
                {!result && currentWord?.example ? (
                  <Text style={[styles.exampleText, { color: theme.textTertiary }]} numberOfLines={2}>
                    💡 {currentWord.example}
                  </Text>
                ) : null}
              </View>
            </Animated.View>

            {/* ── Input area (hidden once result is shown) ── */}
            {!result && (
              <>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                  placeholder={`"${currentWord?.word ?? ''}" kelimesini kullanarak bir cümle yaz…`}
                  placeholderTextColor={theme.textTertiary}
                  value={sentence}
                  onChangeText={setSentence}
                  multiline
                  textAlignVertical="top"
                  autoCapitalize="sentences"
                  autoCorrect={false}
                />

                <Animated.View style={{ transform: [{ scale: submitScale }], opacity: sentence.trim().length === 0 ? 0.5 : 1 }}>
                  <TouchableOpacity
                    onPress={handleSubmit}
                    onPressIn={onPressIn}
                    onPressOut={onPressOut}
                    disabled={sentence.trim().length === 0 || isAnalyzing}
                    activeOpacity={1}
                    style={{ borderRadius: radius.full, overflow: 'hidden', marginBottom: spacing.sm }}
                  >
                    <LinearGradient
                      colors={['#6C63FF', '#9B5CF6']}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                      style={styles.submitGradient}
                    >
                      {isAnalyzing ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <>
                          <Text style={styles.submitText}>Analiz Et</Text>
                          <Ionicons name="sparkles" size={16} color="#fff" style={{ marginLeft: 8 }} />
                        </>
                      )}
                    </LinearGradient>
                  </TouchableOpacity>
                </Animated.View>

                {/* Skip current word */}
                <TouchableOpacity onPress={handleSkip} style={styles.skipLink}>
                  <Text style={[styles.skipLinkText, { color: theme.textTertiary }]}>Bu kelimeyi atla</Text>
                  <Ionicons name="chevron-forward" size={14} color={theme.textTertiary} />
                </TouchableOpacity>
              </>
            )}

            {/* ── Result card ── */}
            {result && (
              <Animated.View style={cardSlide(resultAnim)}>
                <View style={[
                  styles.resultCard,
                  {
                    backgroundColor: statusBg,
                    borderColor:     statusBorder,
                  },
                ]}>
                  {/* Status icon */}
                  <Ionicons
                    name={statusIcon as any}
                    size={40}
                    color={statusColor}
                    style={{ alignSelf: 'center' }}
                  />

                  {/* Short local verdict — category-level only.
                      Full explanation is in the AI panel (displayFeedback). */}
                  <Text style={[styles.resultFeedback, { color: statusColor }]}>
                    {localVerdictText}
                  </Text>

                  {/* XP preview — mirrors decideSentenceReward, the function
                      that awards XP in handleNext.  Only a verified AI
                      evaluation earns points; nothing is shown while loading. */}
                  {reward && !isDetailedAnalyzing && (() => {
                    const bad = { icon: 'close-circle-outline', fg: theme.incorrect, bg: theme.incorrect + '20' };
                    const badge =
                      reward.kind === 'verified-perfect'    ? { icon: 'star', fg: theme.correct, bg: theme.correct + '20', text: '+10 puan kazandın!' } :
                      reward.kind === 'verified-acceptable' ? { icon: 'star-outline', fg: '#B45309', bg: '#FEF3C7', text: '+5 puan (düzelt → +10 puan)' } :
                      reward.kind === 'verified-flawed'     ? { ...bad, text: '0 puan — yapısal hata düzeltilmeli' } :
                      reward.kind === 'verified-rejected' || (reward.kind === 'local-fail' && !result.usedTargetWord)
                                                            ? { ...bad, text: '0 puan — hedef kelime kullanılmadı' } :
                      reward.kind === 'local-fail'          ? { ...bad, text: '0 puan — dilbilgisi hatası düzeltilmeli' } :
                      { icon: 'information-circle-outline', fg: theme.textSecondary, bg: theme.textSecondary + '15',
                        text: isPremium ? 'Puan yok — cümle AI ile doğrulanamadı' : 'Puan yok — puan yalnızca ayrıntılı analizle verilir' };
                    return (
                      <View style={[styles.xpEarned, { backgroundColor: badge.bg }]}>
                        <Ionicons name={badge.icon as any} size={14} color={badge.fg} style={{ marginRight: 4 }} />
                        <Text style={[styles.xpEarnedText, { color: badge.fg }]}>{badge.text}</Text>
                      </View>
                    );
                  })()}

                  {/* User's sentence */}
                  <View style={[styles.sentenceDisplay, { backgroundColor: theme.surface + 'CC' }]}>
                    <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>Yazdığın cümle:</Text>
                    <Text style={{ color: theme.text, fontSize: 15, fontStyle: 'italic' }}>"{sentence}"</Text>
                  </View>

                  {/* Corrected version — prefer local's grammar-fix sentence when
                      local caught an error; suppress if detailed panel shows its own.
                      CORRECTION RELIABILITY GATE: before displaying a corrected
                      sentence, validate that it is itself free of grammar errors.
                      A wrong correction is worse than no correction — if the local
                      rule only partially fixed the sentence (e.g. removed "to" but
                      did not convert the following bare verb to -ing), suppress the
                      correction and fall back to the word's example sentence. */}
                  {/* Local correction — only a correction assessCorrection accepted.
                      If the sentence has an error and no safe correction exists,
                      a correct-usage EXAMPLE is shown instead, labelled as such:
                      it is not a corrected version of the learner's sentence. */}
                  {correctionDisplay?.localCorrected && (!detailedResult || result.status === 'fail') ? (
                    <View style={[styles.correctedBox, { backgroundColor: theme.primaryLight, borderColor: theme.primary + '40' }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Ionicons name="create-outline" size={13} color={theme.primary} />
                        <Text style={[styles.boxLabel, { color: theme.primary }]}>Düzeltilmiş hali:</Text>
                      </View>
                      <Text style={{ color: theme.text, fontSize: 15 }}>{correctionDisplay.localCorrected}</Text>
                    </View>
                  ) : !detailedResult && result.status === 'fail' && result.usedTargetWord && (correctionDisplay?.examples.length ?? 0) > 0 ? (
                    <View style={[styles.correctedBox, { backgroundColor: '#FEF3C720', borderColor: '#F59E0B40' }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Ionicons name="bulb-outline" size={13} color="#B45309" />
                        <Text style={[styles.boxLabel, { color: '#B45309' }]}>Örnek kullanım — senin cümlenin düzeltilmiş hali değil:</Text>
                      </View>
                      {correctionDisplay!.examples.map((ex, i) => (
                        <Text key={i} style={{ color: theme.text, fontSize: 15, fontStyle: 'italic' }}>{ex}</Text>
                      ))}
                    </View>
                  ) : null}

                  {/* ── AI hata / timeout mesajı ── */}
                  {!detailedResult && !isDetailedAnalyzing && aiError && (
                    <View style={styles.aiInfoRow}>
                      <Ionicons name="warning-outline" size={14} color="#B45309" />
                      <Text style={[styles.aiInfoText, { color: '#B45309' }]}>
                        Detaylı analiz alınamadı. Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez. Devam edebilirsin.
                      </Text>
                    </View>
                  )}

                  {/* ── Günlük Premium kotası dolu ── */}
                  {isPremium && quotaActive && !detailedResult && !isDetailedAnalyzing && shouldAutoAnalyze(result, sentence) && (
                    <View style={styles.aiInfoRow}>
                      <Ionicons name="information-circle-outline" size={14} color={theme.textSecondary} />
                      <Text style={[styles.aiInfoText, { color: theme.textSecondary }]}>
                        {`Bugünkü ayrıntılı analiz sınırına ulaştın${quotaHit?.limit ? ` (${quotaHit.limit} cümle)` : ''}.`}
                        {formatResetTime(quotaHit?.resetAt ?? null) ? ` Sınır ${formatResetTime(quotaHit?.resetAt ?? null)} itibarıyla yenilenir.` : ''}
                        {' Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez.'}
                      </Text>
                    </View>
                  )}

                  {/* ── Ayrıntılı analiz geçici olarak kullanılamıyor (503) ── */}
                  {aiDenial?.kind === 'unavailable' && !isDetailedAnalyzing && (
                    <View style={styles.aiInfoRow}>
                      <Ionicons name="cloud-offline-outline" size={14} color="#B45309" />
                      <Text style={[styles.aiInfoText, { color: '#B45309' }]}>
                        Ayrıntılı analiz şu anda geçici olarak kullanılamıyor. Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez. Biraz sonra tekrar deneyebilirsin.
                      </Text>
                    </View>
                  )}

                  {/* ── Premium artık etkin değil (402 / 403) ── */}
                  {aiDenial?.kind === 'not_premium' && (
                    <View style={styles.aiInfoRow}>
                      <Ionicons name="alert-circle-outline" size={14} color="#B45309" />
                      <Text style={[styles.aiInfoText, { color: '#B45309' }]}>
                        Premium aboneliğin şu anda etkin görünmüyor, bu yüzden ayrıntılı analiz yapılamadı. Bu sonuç yalnızca hızlı kontrol.
                      </Text>
                    </View>
                  )}

                  {/* ── Premium: detailed AI analysis button ── */}
                  {isPremium && !verifiedDetail && !isDetailedAnalyzing && !quotaActive && (
                    <TouchableOpacity
                      onPress={handleAiAnalysisTap}
                      style={[styles.premiumBtn, { borderColor: '#7C3AED', backgroundColor: '#EDE9FE' }]}
                    >
                      <Ionicons
                        name={aiError || aiDenial || detailedResult ? 'refresh' : 'sparkles'}
                        size={15}
                        color="#7C3AED"
                      />
                      <Text style={[styles.premiumBtnText, { color: '#7C3AED' }]}>
                        {aiError || aiDenial || detailedResult
                          ? 'AI Analizini Tekrar Dene'
                          : 'Detaylı AI Analizi Al'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* ── Free: compact upsell + static example analysis ── */}
                  {!isPremium && (
                    <View style={[styles.correctedBox, { backgroundColor: '#EDE9FE', borderColor: '#7C3AED40' }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <MaterialCommunityIcons name="crown" size={13} color="#7C3AED" />
                        <Text style={[styles.boxLabel, { color: '#7C3AED' }]}>Ayrıntılı yapay zekâ analizi Premium ile</Text>
                      </View>
                      <Text style={[styles.aiInfoText, { color: theme.textSecondary }]}>
                        Dilbilgisi, anlam ve doğallık geri bildirimi, Türkçe açıklamalar ve güvenli düzeltmeler. Puan yalnızca bu analizle verilir.
                      </Text>
                      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: 4 }}>
                        <TouchableOpacity
                          onPress={() => navigation.navigate('Premium')}
                          style={[styles.premiumBtn, { flex: 1, borderColor: '#7C3AED', backgroundColor: '#7C3AED' }]}
                        >
                          <Text style={[styles.premiumBtnText, { color: '#fff' }]}>Premium'u incele</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setShowDemo(v => !v)}
                          style={[styles.premiumBtn, { flex: 1, borderColor: '#7C3AED', backgroundColor: 'transparent' }]}
                        >
                          <Text style={[styles.premiumBtnText, { color: '#7C3AED' }]}>
                            {showDemo ? 'Örneği gizle' : 'Örnek analizi gör'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {!isPremium && showDemo && (
                    <View style={{ gap: spacing.sm }}>
                      <View style={[styles.sentenceDisplay, { backgroundColor: theme.surface + 'CC' }]}>
                        <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>
                          Örnek analiz — bu senin cümlen değil, Premium analizinin nasıl göründüğünü gösteren hazır bir örnek.
                        </Text>
                        <Text style={{ color: theme.text, fontSize: 14 }}>
                          Hedef kelime: <Text style={{ fontWeight: '700' }}>{demo.targetWord}</Text>
                        </Text>
                        <Text style={{ color: theme.text, fontSize: 15, fontStyle: 'italic' }}>"{demo.sentence}"</Text>
                      </View>
                      <AnalysisPanel
                        detailed={demo.result}
                        title="Örnek analiz"
                        theme={theme}
                        effectiveStatus={demo.result.status}
                        displayFeedback={demo.result.shortFeedbackTr}
                        correction={demoCorrection}
                      />
                      <TouchableOpacity onPress={() => setDemoIndex(i => i + 1)} style={styles.skipLink}>
                        <Text style={[styles.skipLinkText, { color: '#7C3AED' }]}>Sonraki örnek</Text>
                        <Ionicons name="chevron-forward" size={14} color="#7C3AED" />
                      </TouchableOpacity>
                    </View>
                  )}

                  {isDetailedAnalyzing && (
                    <View style={styles.premiumLoading}>
                      <ActivityIndicator size="small" color="#7C3AED" />
                      <Text style={{ color: '#7C3AED', fontSize: 13, fontWeight: '600', marginLeft: 8 }}>
                        AI Analizi yükleniyor…
                      </Text>
                    </View>
                  )}

                  {detailedResult && (
                    <AnalysisPanel
                      detailed={detailedResult}
                      theme={theme}
                      effectiveStatus={effectiveStatus}
                      displayFeedback={displayFeedback}
                      correction={correctionDisplay}
                    />
                  )}

                  {/* Actions */}
                  <View style={styles.resultActions}>
                    <TouchableOpacity
                      onPress={handleRetry}
                      disabled={isDetailedAnalyzing}
                      style={[
                        styles.retryBtn,
                        {
                          borderColor: theme.border,
                          backgroundColor: theme.surface,
                          opacity: isDetailedAnalyzing ? 0.4 : 1,
                        },
                      ]}
                    >
                      <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>Tekrar Dene</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={handleNext}
                      disabled={isDetailedAnalyzing}
                      style={[styles.nextBtn, { overflow: 'hidden', opacity: isDetailedAnalyzing ? 0.5 : 1 }]}
                    >
                      <LinearGradient
                        colors={['#6C63FF', '#9B5CF6']}
                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                        style={StyleSheet.absoluteFillObject}
                      />
                      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>
                        {currentIndex + 1 < queue.length ? 'Sonraki Kelime' : 'Bitir'}
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color="#fff" style={{ marginLeft: 4 }} />
                    </TouchableOpacity>
                  </View>
                </View>
              </Animated.View>
            )}
          </ScrollView>
        </SafeAreaView>

        {/* ── AI consent (Premium, before the first detailed analysis) ── */}
        <AiConsentModal
          visible={consentVisible}
          theme={theme}
          onAccept={handleConsentAccept}
          onDecline={() => setConsentVisible(false)}
          onOpenPrivacyPolicy={() => { Linking.openURL(PRIVACY_POLICY_URL).catch(() => {}); }}
        />
      </View>
    </KeyboardAvoidingView>
  );
};

// ─── Detailed analysis panel ───────────────────────────────────────────────────
//
// Renders a detailed analysis — the learner's real one, or the static
// "Örnek analiz" shown to Free users.  Corrections come only through
// decideCorrectionDisplay (the correction gate).

function AnalysisPanel({ detailed, title, theme, effectiveStatus, displayFeedback, correction }: {
  detailed:        DetailedAnalysisResult;
  /** Header for a verified result (default "AI Analizi"). */
  title?:          string;
  theme:           ReturnType<typeof getTheme>;
  effectiveStatus: 'perfect' | 'partial' | 'fail';
  displayFeedback: string;
  correction:      Pick<CorrectionDisplay, 'panelCorrected' | 'alternative' | 'examples'> | null;
}) {
  return (
    <View style={[styles.premiumPanel, { backgroundColor: theme.surface, borderColor: '#7C3AED40' }]}>
      {/* Panel header + score */}
      <View style={styles.premiumHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name={detailed.verified ? 'sparkles' : 'flash-outline'} size={15} color={detailed.verified ? '#7C3AED' : theme.textSecondary} />
          <Text style={[styles.premiumHeaderTitle, { color: detailed.verified ? '#7C3AED' : theme.textSecondary }]}>
            {detailed.verified ? (title ?? 'AI Analizi') : 'Hızlı kontrol — AI değerlendirmesi alınamadı'}
          </Text>
        </View>
        {/* A score is shown only for a verified evaluation. */}
        {detailed.verified && <View style={[
          styles.scoreBadge,
          {
            backgroundColor:
              detailed.score >= 85 ? theme.correct  + '25' :
              detailed.score >= 65 ? '#F59E0B25' : theme.incorrect + '25',
          },
        ]}>
          <Text style={[
            styles.scoreBadgeText,
            {
              color:
                detailed.score >= 85 ? theme.correct :
                detailed.score >= 65 ? '#B45309'  : theme.incorrect,
            },
          ]}>
            Kalite: {detailed.score}/100
          </Text>
        </View>}
      </View>

      {/* Turkish feedback — with false-praise guard:
          never show positive message when the verdict is bad. */}
      <Text style={[styles.premiumFeedback, { color: theme.text }]}>
        {(() => {
          if (!detailed.verified) {
            return 'Cümlen şu an AI ile değerlendirilemedi. Aşağıdakiler yalnızca otomatik kontrollerin bulguları; cümle doğrulanmadığı için puan verilmez.';
          }
          const fb = detailed.shortFeedbackTr;
          const isDowngraded = effectiveStatus === 'partial' || effectiveStatus === 'fail';
          if (isDowngraded && /great|perfect|excellent|awesome|well done|harika|mükemmel/i.test(fb)) {
            return effectiveStatus === 'partial'
              ? 'Cümlende yapısal sorun var. Aşağıdaki geri bildirimi kontrol et.'
              : 'Cümle önemli değişiklikler gerektiriyor. Tekrar dene.';
          }
          return fb;
        })()}
      </Text>

      {/* AI / LT corrected sentence — shown BEFORE the issue list
          so the user sees "what's correct" before "why it's wrong".
          CORRECTION RELIABILITY GATE: validate before display. */}
      {correction?.panelCorrected && (
        <View style={[styles.premiumBox, { backgroundColor: theme.primaryLight, borderColor: theme.primary + '30' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons
              name={detailed.correctionType === 'rewrite' ? 'refresh-outline' : 'create-outline'}
              size={13}
              color={theme.primary}
            />
            <Text style={[styles.boxLabel, { color: theme.primary }]}>
              {detailed.correctionType === 'minor_fix' ? 'Küçük düzeltme:' : 'Düzeltilmiş hali:'}
            </Text>
          </View>
          <Text style={{ color: theme.text, fontSize: 14 }}>{correction.panelCorrected}</Text>
        </View>
      )}

      {/* More natural alternative — shown before issues so the
          user sees the better phrasing before the explanation. */}
      {correction?.alternative && (
        <View style={[styles.premiumBox, { backgroundColor: '#FEF3C720', borderColor: '#F59E0B40' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name="bulb-outline" size={13} color="#B45309" />
            <Text style={[styles.boxLabel, { color: '#B45309' }]}>Alternatif — daha doğal bir ifade:</Text>
          </View>
          <Text style={{ color: theme.text, fontSize: 14, fontStyle: 'italic' }}>
            {correction.alternative}
          </Text>
        </View>
      )}

      {/* Correct-usage examples — shown when the sentence has an
          error and no safe correction exists (REJECTED or FLAWED).
          Labelled: an example is not the learner's sentence
          corrected.  AI examples are used only from a verified
          evaluation and only if they pass the same grammar gate. */}
      {(correction?.examples.length ?? 0) > 0 && (
        <View style={[styles.premiumBox, { backgroundColor: '#FEF3C720', borderColor: '#F59E0B40' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name="bulb-outline" size={13} color="#B45309" />
            <Text style={[styles.boxLabel, { color: '#B45309' }]}>Örnek kullanım — senin cümlenin düzeltilmiş hali değil:</Text>
          </View>
          {correction!.examples.map((ex, i) => (
            <Text key={i} style={{ color: theme.text, fontSize: 14, fontStyle: 'italic' }}>• {ex}</Text>
          ))}
        </View>
      )}

      {/* Grammar issues — sorted by severity (error → warning → suggestion)
          so structural errors always appear before punctuation hints.
          Deduplicated: skip issues whose text matches displayFeedback
          or is an exact duplicate within the list. */}
      {(() => {
        const SEVERITY_RANK: Record<string, number> = { error: 0, warning: 1, suggestion: 2 };
        const visibleIssues = detailed.issues
          .filter((iss, idx, arr) =>
            arr.findIndex(o => o.messageTr === iss.messageTr) === idx &&
            iss.messageTr !== displayFeedback
          )
          .sort((a, b) =>
            (SEVERITY_RANK[a.severity] ?? 2) - (SEVERITY_RANK[b.severity] ?? 2)
          );
        if (visibleIssues.length === 0) return null;
        return (
          <View style={styles.issueList}>
            {visibleIssues.map((issue, i) => (
              <View key={i} style={styles.issueRow}>
                <Ionicons
                  name={
                    issue.severity === 'error'   ? 'close-circle' :
                    issue.severity === 'warning' ? 'warning'      : 'bulb-outline'
                  }
                  size={14}
                  color={
                    issue.severity === 'error'   ? theme.incorrect :
                    issue.severity === 'warning' ? '#B45309'       : theme.primary
                  }
                />
                <Text style={[styles.issueText, {
                  color: issue.severity === 'error'   ? theme.incorrect :
                         issue.severity === 'warning' ? '#B45309'       : theme.textSecondary,
                }]}>
                  {issue.messageTr}
                </Text>
              </View>
            ))}
          </View>
        );
      })()}
    </View>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  headerBackBtn: {
    width: 40, height: 40,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 20,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSub:   { fontSize: 12, color: 'rgba(255,255,255,0.75)', marginTop: 1 },
  progressBadge: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    minWidth: 52,
    alignItems: 'center',
  },
  progressBadgeText: { color: '#fff', fontWeight: '800', fontSize: 13 },

  xpBar: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    alignSelf: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: 4,
    borderRadius: radius.full,
  },
  xpBarText: { fontWeight: '800', fontSize: 13 },

  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl },

  // ── Word card ──
  wordCard: {
    borderRadius: radius.xl,
    padding: spacing.xl,
    marginBottom: spacing.lg,
    overflow: 'hidden',
    alignItems: 'center',
    gap: spacing.sm,
  },
  wordCardLabel: {
    fontSize: 11, fontWeight: '700', letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  wordText: {
    fontSize: 40, fontWeight: '900', textAlign: 'center', letterSpacing: -0.5,
  },
  translationPill: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderRadius: radius.full,
    marginTop: spacing.xs,
  },
  translationText: { fontSize: 15, fontWeight: '700' },
  exampleText: {
    fontSize: 13, fontStyle: 'italic', textAlign: 'center',
    marginTop: spacing.sm, lineHeight: 18,
  },

  // ── Input ──
  input: {
    borderRadius: radius.xl,
    borderWidth: 2,
    padding: spacing.md,
    fontSize: 16,
    minHeight: 120,
    lineHeight: 24,
    marginBottom: spacing.md,
  },
  submitGradient: {
    height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  skipLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 4, paddingVertical: spacing.md,
  },
  skipLinkText: { fontSize: 14, fontWeight: '600' },

  // ── Result ──
  resultCard: {
    borderRadius: radius.xl, borderWidth: 1.5,
    padding: spacing.lg, marginBottom: spacing.lg, gap: spacing.md,
  },
  resultFeedback: {
    fontSize: 15, fontWeight: '700', textAlign: 'center', lineHeight: 22,
  },
  xpEarned: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.full,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    alignSelf: 'center',
  },
  xpEarnedText: { fontWeight: '800', fontSize: 14 },
  sentenceDisplay: { borderRadius: radius.md, padding: spacing.md, gap: 4 },
  correctedBox: { borderRadius: radius.md, padding: spacing.md, gap: 4, borderWidth: 1 },
  boxLabel: { fontSize: 12, fontWeight: '600' },

  resultActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  retryBtn: {
    flex: 1, height: 52, borderRadius: radius.full,
    borderWidth: 1.5, alignItems: 'center', justifyContent: 'center',
  },
  nextBtn: {
    flex: 1, height: 52, borderRadius: radius.full,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },

  // ── Finish screen ──
  xpSummary: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
    borderRadius: radius.full, marginBottom: spacing.xl,
  },
  xpSummaryText: { fontSize: 18, fontWeight: '800' },
  finishActions: { flexDirection: 'row', gap: spacing.md, width: '100%' },
  finishBtn: {
    flex: 1, height: 52, borderRadius: radius.full,
    borderWidth: 1.5, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center',
  },
  finishBtnGradient: {
    flex: 1, height: 52, borderRadius: radius.full,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },

  actionBtn: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.full },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },

  // ── AI info rows (quota / error) ──
  aiInfoRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    paddingVertical: spacing.xs,
  },
  aiInfoText: { fontSize: 12, flex: 1, lineHeight: 17 },

  // ── Premium AI panel ──
  premiumBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    borderRadius: radius.full, borderWidth: 1.5,
  },
  premiumBtnText: { fontSize: 13, fontWeight: '700' },
  premiumLoading: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  premiumPanel: {
    borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.sm,
  },
  premiumHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  premiumHeaderTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  scoreBadge: {
    paddingHorizontal: spacing.sm, paddingVertical: 3,
    borderRadius: radius.full,
  },
  scoreBadgeText: { fontSize: 13, fontWeight: '800' },
  premiumFeedback: { fontSize: 14, lineHeight: 20 },
  issueList: { gap: 6 },
  issueRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  issueText: { fontSize: 13, flex: 1, lineHeight: 18 },
  premiumBox: {
    borderRadius: radius.md, borderWidth: 1, padding: spacing.sm, gap: 4,
  },
});
