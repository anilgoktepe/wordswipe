import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  type ScrollViewInstance,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Animated,
  Easing,
  ActivityIndicator,
  Linking,
  AccessibilityInfo,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { getLocalWords, getEffectiveVocab, Word } from '../services/vocabularyService';
import { analyzeSentenceLocal, LocalAnalysisResult, toLocalAnalysisSummary } from '../services/sentenceAnalysisService';
import {
  decideCorrectionDisplay,
  CorrectionDisplay,
  correctionLabel,
  QUICK_CHECK_BADGE_TR,
  QUICK_CHECK_NO_ISSUE_TR,
  FREE_STRUCTURAL_SCORE_TR,
} from '../utils/correctionDisplay';
import { decideSentenceReward, sentenceSrsAction, isMeaningfulSentenceAttempt } from '../utils/sentenceReward';
import { awardXpToApply } from '../utils/sentenceAwardLedger';
import { cardCopyReferences, isExampleCopy } from '../utils/exampleCopy';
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
import { getTheme, spacing, radius, typography, toneColors, Tone, minTouch, iconSize, motion } from '../utils/theme';
import { FREE_SENTENCE_SESSION_CAP } from '../utils/monetization';
import { AiConsentModal } from '../components/MonetizationModals';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { ScreenHeader } from '../components/ScreenHeader';
import { useReduceMotion } from '../hooks/useReduceMotion';
import type { PartOfSpeech } from '../data/vocabulary';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * How long "Bu kelimeyi atla" ignores a tap after the keyboard starts to open
 * or close: the example button folds and the input area moves ~40 pt, so a tap
 * aimed at "Analiz Et" can land on it (device QA 2026-12-10).  Covers the
 * keyboard animation (~250 ms) and the layout that follows.
 */
const KEYBOARD_SETTLE_MS = 400;

const POS_LABEL_TR: Partial<Record<PartOfSpeech, string>> = {
  noun: 'isim',
  verb: 'fiil',
  adjective: 'sıfat',
  adverb: 'zarf',
  phrase: 'kalıp',
};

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
  // server's short cache, a new card is always a new evaluation.  XP comes
  // from the server's award for each verified evaluation, added once per
  // award id (APPLY_SENTENCE_AWARD) as soon as it arrives.
  const attemptIdRef = useRef(newAttemptId());
  // Award ids already counted in this session's "+N puan" header.
  const countedAwardsRef = useRef(new Set<string>());
  // A11: sentences shown on this card that a copy is checked against
  // (corrections, alternatives, examples).  Reset on every new card.
  const shownRef = useRef<string[]>([]);
  // A11: this card's sentence is an exact copy of a shown example.
  const [copied, setCopied] = useState(false);
  const settledResultRef = useRef<object | null>(null);
  // isDetailedAnalyzing lags a render: a second tap in that window would start
  // a second paid call, and a response arriving after "Sonraki" would attach
  // the previous sentence's verdict (and its XP) to the next card.
  const detailedInFlightRef = useRef(false);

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

  // A11: remember what this card showed (the alternative and the examples;
  // a correction of the learner's own sentence is not a copy reference).
  useEffect(() => {
    if (!correctionDisplay || !result) return;
    for (const t of cardCopyReferences(correctionDisplay, sentence)) {
      if (!shownRef.current.includes(t)) shownRef.current.push(t);
    }
  });
  // The references sent with a paid analysis: the word's example (custom
  // words have no built-in one on the server) and the latest shown sentences.
  const copyReferences = (): string[] =>
    [currentWord?.example, ...shownRef.current.slice(-7)].filter((t): t is string => !!t && t.length <= 800);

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
    if (effectiveStatus === 'perfect') return verifiedDetail ? result.feedbackTr : QUICK_CHECK_NO_ISSUE_TR;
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

  // Tone for the result card.
  // When a detailed verdict is available, it is used as the primary signal
  // (FLAWED → error even if local status was partial).
  // Falls back to effectiveStatus while AI is still loading or didn't run.
  const _verdict = verifiedDetail?.verdict ?? null;
  const statusTone: Tone = _verdict === 'PERFECT'    ? 'success'
                         : _verdict === 'ACCEPTABLE' ? 'warning'
                         : _verdict !== null         ? 'error'      // FLAWED or REJECTED
                         : effectiveStatus === 'perfect' ? 'primary'  // unverified: neutral, not success green
                         : effectiveStatus === 'partial'  ? 'warning'
                         :                                  'error';
  const statusColors = toneColors(theme, statusTone);
  const statusIcon: IconName = _verdict === 'PERFECT'    ? 'checkmark-circle'
                     : _verdict === 'ACCEPTABLE' ? 'warning'
                     : _verdict !== null         ? 'close-circle'
                     : effectiveStatus === 'perfect' ? 'information-circle'
                     : effectiveStatus === 'partial'  ? 'warning'
                     :                                  'close-circle';

  // Puan line — what the server's award added (A3: at most 10 per word per
  // day, the day's best).  Only a verified AI evaluation earns points; nothing
  // is shown while loading.  A grammar error or a missing target word is
  // 0 points on every tier — never "only with the detailed analysis".
  // A copy of an example says so (A11).
  const awardedXp = detailedResult?.reward && reward ? awardXpToApply(detailedResult.reward, reward.xp) : null;
  const xpNotice: { tone: Tone; icon: IconName; text: string } | null = copied && result ? (
    { tone: 'neutral', icon: 'copy-outline', text: 'Örnek cümleyi doğru tekrar ettin. Puan kazanmak için kendi cümleni kur.' }
  ) : result && reward && !isDetailedAnalyzing ? (
    (reward.kind === 'verified-perfect' || reward.kind === 'verified-acceptable') && awardedXp === null
                                          ? { tone: 'neutral', icon: 'information-circle-outline', text: 'Puan şu an kaydedilemedi' } :
    reward.kind === 'verified-perfect'    ? (
      awardedXp === 10 ? { tone: 'success', icon: 'star', text: '+10 puan kazandın!' } :
      awardedXp! > 0   ? { tone: 'success', icon: 'star', text: `+${awardedXp} puan kazandın — bu kelimenin bugünkü 10 puanı tamam` } :
                         { tone: 'success', icon: 'checkmark-circle-outline', text: 'Doğru! Bu kelimenin bugünkü puanını zaten aldın' }) :
    reward.kind === 'verified-acceptable' ? (
      awardedXp! > 0   ? { tone: 'warning', icon: 'star-outline', text: `+${awardedXp} puan (düzeltirsen +5 puan daha)` } :
                         { tone: 'warning', icon: 'star-outline', text: '0 puan — bu kelimeden bugün zaten puan aldın' }) :
    reward.kind === 'verified-flawed'     ? { tone: 'neutral', icon: 'close-circle-outline', text: '0 puan — yapısal hata düzeltilmeli' } :
    reward.kind === 'verified-rejected' || (reward.kind === 'local-fail' && !result.usedTargetWord)
                                          ? { tone: 'neutral', icon: 'close-circle-outline', text: '0 puan — hedef kelime kullanılmadı' } :
    reward.kind === 'local-fail'          ? { tone: 'neutral', icon: 'close-circle-outline', text: isPremium ? '0 puan — dilbilgisi hatası düzeltilmeli' : FREE_STRUCTURAL_SCORE_TR } :
    { tone: 'neutral', icon: 'information-circle-outline',
      text: isPremium ? 'Puan yok — cümle AI ile doğrulanamadı' : 'Puan yok — puan yalnızca ayrıntılı analizle verilir' }
  ) : null;

  // VoiceOver: the verdict and its puan line appear in place (no new screen),
  // so they are announced — and again only when they change (e.g. when the
  // detailed analysis replaces the quick check).
  const verdictA11yLabel = verifiedDetail ? localVerdictText : `Hızlı dilbilgisi kontrolü. ${localVerdictText}`;
  const resultAnnouncement = result
    ? [verdictA11yLabel, xpNotice?.text].filter(Boolean).join('. ')
    : '';
  useEffect(() => {
    if (resultAnnouncement) AccessibilityInfo.announceForAccessibility(resultAnnouncement);
  }, [resultAnnouncement]);

  // ── Animations ──────────────────────────────────────────────────────────────
  // Functional reveal only; skipped under Reduce Motion.
  const reduceMotion = useReduceMotion();
  const cardAnim    = useRef(new Animated.Value(0)).current;
  const resultAnim  = useRef(new Animated.Value(0)).current;

  const reveal = (anim: Animated.Value) => {
    if (reduceMotion) { anim.setValue(1); return; }
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: motion.base, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  // Re-animate the word card whenever the active word changes.
  useEffect(() => { reveal(cardAnim); }, [currentIndex]);
  useEffect(() => { if (result) reveal(resultAnim); }, [result]);

  const cardSlide = (anim: Animated.Value) => ({
    opacity: anim,
    transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
  });

  // The example hint folds away while typing so the target word, the input
  // and the submit button fit above the keyboard on a 375×667 screen.
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const keyboardMovedAtRef = useRef(0);

  // The example sentence is opt-in, per word: shown up front it hands the
  // learner a ready answer to copy.  Keyed by index so it closes on every new word.
  const [hintOpenFor, setHintOpenFor] = useState<number | null>(null);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => { keyboardMovedAtRef.current = Date.now(); keyboardVisibleRef.current = true; setKeyboardVisible(true); });
    const hide = Keyboard.addListener(hideEvent, () => { keyboardMovedAtRef.current = Date.now(); keyboardVisibleRef.current = false; setKeyboardVisible(false); });
    return () => { show.remove(); hide.remove(); };
  }, []);

  // At the largest text sizes the folded hint is not enough: the input and
  // "Analiz Et" stayed under the keyboard (measured on iPhone SE).  While the
  // keyboard is up, scroll just far enough to keep the submit button above
  // it; when it already fits — every default text size — nothing moves.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const keyboardVisibleRef = useRef(false);
  const scrollYRef = useRef(0);
  const viewportHRef = useRef(0);
  const submitBottomRef = useRef(0);
  // Deferred one frame: the viewport and the button move in the same layout
  // pass (the hint folds as the keyboard opens), and their onLayout events
  // arrive one by one — measuring after the first one overshot by the hint.
  const revealFrameRef = useRef<number | null>(null);
  const revealSubmit = useCallback(() => {
    if (revealFrameRef.current !== null) cancelAnimationFrame(revealFrameRef.current);
    revealFrameRef.current = requestAnimationFrame(() => {
      revealFrameRef.current = null;
      if (!keyboardVisibleRef.current || viewportHRef.current === 0) return;
      const target = submitBottomRef.current + spacing.sm - viewportHRef.current;
      if (target > scrollYRef.current) scrollRef.current?.scrollTo({ y: target, animated: !reduceMotion });
    });
  }, [reduceMotion]);
  useEffect(() => () => { if (revealFrameRef.current !== null) cancelAnimationFrame(revealFrameRef.current); }, []);

  // When that scroll takes the target word out of view (largest text sizes),
  // a one-line reminder stays above the list while the keyboard is up.
  const wordTopRef = useRef({ card: 0, word: 0 });
  const [wordScrolledAway, setWordScrolledAway] = useState(false);

  // ── Actions ─────────────────────────────────────────────────────────────────

  // Core AI runner — called by both auto-trigger (handleSubmit) and manual tap.
  // Premium only; the server enforces it again (entitlement + daily quota).
  const _runDetailedAnalysis = useCallback(async (localResult: LocalAnalysisResult) => {
    if (!isPremium || isDetailedAnalyzing || !currentWord || detailedInFlightRef.current) return;
    detailedInFlightRef.current = true;
    setAiError(false);
    setAiDenial(null);
    setIsDetailedAnalyzing(true);

    const localAnalysis: LocalAnalysisSummary = toLocalAnalysisSummary(localResult);
    const attemptId = attemptIdRef.current;
    // Until the award arrives the attempt is pending: if the response is lost
    // (network, app killed) the award is asked for again on the next launch.
    dispatch({ type: 'SENTENCE_ATTEMPT_PENDING', attemptId });

    try {
      const analysis = await analyzeSentenceDetailed({
        targetWord: currentWord.word,
        sentence,
        userLevel:  currentWord.level,
        localAnalysis,
        attemptId,
        shown:      copyReferences(),
      }, paidAiSession);
      setDetailedResult(analysis);
      // A3: the server's award, added once per award id — never XP the server
      // did not confirm, never more than this result is worth here.
      const award = analysis.reward;
      if (award) {
        const xp = awardXpToApply(award, decideSentenceReward(localResult, analysis).xp);
        dispatch({ type: 'APPLY_SENTENCE_AWARD', awardId: award.awardId, xp });
        dispatch({ type: 'SENTENCE_ATTEMPTS_RESOLVED', attemptIds: [attemptId] });
        if (!countedAwardsRef.current.has(award.awardId)) {
          countedAwardsRef.current.add(award.awardId);
          setTotalXp(prev => prev + xp);
        }
      }
    } catch (err) {
      if (err instanceof PaidAiDeniedError) {
        // A refusal is a definitive answer: no award exists for this request.
        dispatch({ type: 'SENTENCE_ATTEMPTS_RESOLVED', attemptIds: [attemptId] });
        const denial = err.denial;
        if (denial.kind === 'example_copy') {
          setCopied(true);
        } else if (denial.kind === 'not_premium') {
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
      detailedInFlightRef.current = false;
      setIsDetailedAnalyzing(false);
    }
  }, [isPremium, currentWord, sentence, isDetailedAnalyzing, dispatch]);

  const handleSubmit = useCallback(() => {
    if (!sentence.trim() || isAnalyzing || !currentWord) return;

    setIsAnalyzing(true);
    setAiError(false);
    const analysis = analyzeSentenceLocal({ targetWord: currentWord.word, sentence });
    setResult(analysis);
    // XP is NOT awarded here: only the server's award for a verified
    // evaluation adds XP (in _runDetailedAnalysis).
    setIsAnalyzing(false);

    // A2: a meaningful attempt is today's study activity — Free or Premium,
    // copy or not.  Activity is not XP (UPDATE_STREAK is once per day).
    if (isMeaningfulSentenceAttempt(sentence, analysis)) dispatch({ type: 'UPDATE_STREAK' });

    // A11: an exact copy of the word's example or of a sentence this card
    // showed earns nothing — no paid call, no XP, no SRS evidence.
    const isCopy = isExampleCopy(sentence, [currentWord.example, ...shownRef.current]);
    setCopied(isCopy);
    if (isCopy) return;

    // Free: local quick check only — no paid call.
    if (isPremium && !quotaActive && shouldAutoAnalyze(analysis, sentence)) {
      if (aiConsent === true) {
        _runDetailedAnalysis(analysis);
      } else if (aiConsent === false && !consentAutoAsked.current) {
        consentAutoAsked.current = true;
        setConsentVisible(true);
      }
    }
  }, [sentence, currentWord, isAnalyzing, isPremium, quotaActive, aiConsent, _runDetailedAnalysis, dispatch]);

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
    if (detailedInFlightRef.current) return;
    // A double tap on "Sonraki" runs this twice with the same closure: settle
    // each result once (no second award, no skipped card).
    if (result && settledResultRef.current === result) return;
    settledResultRef.current = result;

    // ── SRS from the card's final result ─────────────────────────────────────
    // XP was already added from the server's awards as they arrived.  Here the
    // card's last result moves SRS once: utils/sentenceReward decides, and a
    // verified success counts as 'use' evidence only when the server's award
    // says so.  A copy of an example (A11) moves nothing.
    if (result && !copied) {
      const decided = decideSentenceReward(result, detailedResult);
      const outcome = decided.srs === 'advance' && detailedResult?.reward?.evidence !== true
        ? { ...decided, srs: 'none' as const }
        : decided;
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
    setCopied(false);
    shownRef.current = [];
    attemptIdRef.current = newAttemptId();
    setCurrentIndex(prev => prev + 1);
  }, [result, detailedResult, currentWord, copied, dispatch]);

  // No in-flight guard: "Bu kelimeyi atla" renders only while there is no
  // result. The local check sets the result synchronously in handleSubmit, and
  // the detailed analysis starts only after a result exists.  This relies on
  // handleNext and handleRetry, the only mid-card resets of result, refusing
  // to run while detailedInFlightRef is set.
  const handleSkip = useCallback(() => {
    setSentence('');
    setResult(null);
    setDetailedResult(null);
    setAiError(false);
    setAiDenial(null);
    setCopied(false);
    shownRef.current = [];
    attemptIdRef.current = newAttemptId();
    setCurrentIndex(prev => prev + 1);
  }, []);

  // The skip button's own tap: not while the keyboard moves the layout (it
  // discards the typed sentence).  A second tap a moment later works.
  const handleSkipTap = useCallback(() => {
    if (Date.now() - keyboardMovedAtRef.current < KEYBOARD_SETTLE_MS) return;
    handleSkip();
  }, [handleSkip]);

  const handleRetry = useCallback(() => {
    if (detailedInFlightRef.current) return;
    setResult(null);
    setDetailedResult(null);
    setAiError(false);
    setAiDenial(null);
    setCopied(false);
  }, []);

  const handleRestart = useCallback(() => {
    // Navigate away and back to rebuild the queue fresh.
    navigation.replace('SentenceBuilder');
  }, [navigation]);

  // ── Empty state: no known-correct words ───────────────────────────────────────────
  if (learnedIds.length === 0) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <MaterialCommunityIcons name="book-open-variant" size={48} color={theme.textTertiary} style={{ marginBottom: spacing.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text style={[typography.h3, styles.centerText, { color: theme.text, marginBottom: spacing.sm }]} accessibilityRole="header">
          Henüz doğru bildiğin kelime yok
        </Text>
        <Text style={[typography.body, styles.centerText, { color: theme.textSecondary, marginBottom: spacing.xl }]}>
          Önce bir ders tamamla ve testte kelimeleri doğru cevapla, sonra cümle kurma pratiği yap.
        </Text>
        <Button title="Geri Dön" onPress={goBack} theme={theme} />
      </View>
    );
  }

  // ── Finished state: all words in this session done ───────────────────────────
  if (isFinished) {
    const didComplete = completed > 0;
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SafeAreaView style={[styles.container, styles.centered]}>
          <Ionicons
            name={didComplete ? 'trophy' : 'book-outline'}
            size={56}
            color={didComplete ? theme.xp : theme.textTertiary}
            style={{ marginBottom: spacing.lg }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />

          <Text style={[typography.h2, styles.centerText, { color: theme.text, marginBottom: spacing.sm }]} accessibilityRole="header">
            {didComplete ? 'Oturum Tamamlandı!' : 'Oturum Bitti'}
          </Text>
          <Text style={[typography.body, styles.centerText, { color: theme.textSecondary, marginBottom: spacing.xl }]}>
            {didComplete
              ? `${queue.length} kelimeden ${completed} tanesini başarıyla cümlede kullandın.`
              : 'Henüz cümle kurmadın. Hazır olduğunda yeniden deneyebilirsin.'}
          </Text>

          {didComplete && totalXp > 0 && (
            <View style={[styles.xpSummary, { backgroundColor: theme.primaryLight }]} accessible accessibilityLabel={`${totalXp} puan kazandın`}>
              <Ionicons name="star" size={iconSize.md} color={theme.primary} />
              <Text style={[styles.xpSummaryText, { color: theme.primary }]}>+{totalXp} puan kazandın!</Text>
            </View>
          )}

          <View style={styles.finishActions}>
            <Button title="Ana Sayfa" onPress={goBack} theme={theme} />
            <Button title="Yeniden Başla" onPress={handleRestart} variant="outline" theme={theme} />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  // ── Main UI ─────────────────────────────────────────────────────────────────
  const posLabel = currentWord?.partOfSpeech ? POS_LABEL_TR[currentWord.partOfSpeech] : undefined;
  const canShowExample = !result && !!currentWord?.example && !keyboardVisible;
  const showExample = canShowExample && hintOpenFor === currentIndex;
  // Running total hidden while a result is on screen, so it is not confused
  // with the current word's puan line.
  const headerSubtitle = `Kelime ${currentIndex + 1} / ${queue.length}`
    + (totalXp > 0 && !result ? ` · +${totalXp} puan` : '');
  const quotaResetText = formatResetTime(quotaHit?.resetAt ?? null);


  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SafeAreaView style={{ flex: 1 }}>

          <ScreenHeader title="Cümle Kur" subtitle={headerSubtitle} onBack={goBack} theme={theme} />

          {keyboardVisible && wordScrolledAway && currentWord ? (
            <Text
              style={[styles.targetReminder, { color: theme.textSecondary }]}
              maxFontSizeMultiplier={1.5}
            >
              Hedef kelime: <Text style={{ fontWeight: '700', color: theme.text }}>{currentWord.word}</Text>
            </Text>
          ) : null}

          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={64}
            onScroll={e => {
              scrollYRef.current = e.nativeEvent.contentOffset.y;
              setWordScrolledAway(scrollYRef.current > wordTopRef.current.card + wordTopRef.current.word);
            }}
            onLayout={e => { viewportHRef.current = e.nativeEvent.layout.height; revealSubmit(); }}
          >
            {/* ── Target word ── */}
            <Animated.View style={cardSlide(cardAnim)} onLayout={e => { wordTopRef.current.card = e.nativeEvent.layout.y; }}>
              <View
                style={[styles.wordCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
                accessible
                accessibilityLabel={
                  `Bu kelimeyi kullan: ${currentWord?.word ?? ''}, ${currentWord?.translation ?? ''}`
                  + (posLabel ? `, ${posLabel}` : '')
                  + (showExample ? `. Örnek: ${currentWord?.example}` : '')
                }
              >
                <Text style={[typography.label, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.5}>
                  BU KELİMEYİ KULLAN
                </Text>

                {/* Same rule as the flashcard word: one line, shrunk to fit, so a
                    word never breaks mid-word ("chai / r") at the largest text sizes. */}
                <Text
                  style={[typography.word, styles.centerText, { color: theme.text, lineHeight: undefined }]}
                  onLayout={e => { wordTopRef.current.word = e.nativeEvent.layout.y; }}
                  maxFontSizeMultiplier={1.3}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                >
                  {currentWord?.word}
                </Text>

                <View style={styles.meaningRow}>
                  <Text style={[styles.translationText, { color: theme.primary }]}>
                    {currentWord?.translation}
                  </Text>
                  {posLabel ? (
                    <View style={[styles.posChip, { backgroundColor: theme.surfaceSecondary }]}>
                      <Text style={[typography.small, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.3}>{posLabel}</Text>
                    </View>
                  ) : null}
                </View>

                {showExample ? (
                  <View style={styles.exampleRow}>
                    <Ionicons name="bulb-outline" size={14} color={theme.textSecondary} style={{ marginTop: 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                    <Text style={[styles.exampleText, { color: theme.textSecondary }]} numberOfLines={2}>
                      {currentWord?.example}
                    </Text>
                  </View>
                ) : null}
              </View>
              {canShowExample && !showExample ? (
                <Button
                  title="Örnek cümleyi göster"
                  onPress={() => setHintOpenFor(currentIndex)}
                  variant="ghost"
                  size="sm"
                  theme={theme}
                  icon={<Ionicons name="bulb-outline" size={16} color={theme.primary} />}
                  accessibilityHint="Kelimenin kullanıldığı hazır bir örnek cümle gösterir"
                  maxFontSizeMultiplier={1.5}
                  style={styles.hintButton}
                />
              ) : null}
            </Animated.View>

            {/* ── Input area (hidden once result is shown) ── */}
            {!result && (
              <>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                  keyboardAppearance={state.darkMode ? 'dark' : 'light'}
                  placeholder={`"${currentWord?.word ?? ''}" kelimesini kullanarak bir cümle yaz…`}
                  placeholderTextColor={theme.textTertiary}
                  value={sentence}
                  onChangeText={setSentence}
                  multiline
                  textAlignVertical="top"
                  autoCapitalize="sentences"
                  autoCorrect={false}
                  // The placeholder already carries the instruction; VoiceOver reads both.
                  accessibilityLabel="Cümlen"
                />

                <View
                  onLayout={e => {
                    const { y, height } = e.nativeEvent.layout;
                    submitBottomRef.current = y + height;
                    revealSubmit();
                  }}
                >
                  <Button
                    title="Analiz Et"
                    onPress={handleSubmit}
                    theme={theme}
                    disabled={sentence.trim().length === 0}
                    loading={isAnalyzing}
                    accessibilityLabel={isAnalyzing ? 'Analiz ediliyor' : 'Analiz Et'}
                  />
                </View>

                <Button
                  title="Bu kelimeyi atla"
                  onPress={handleSkipTap}
                  variant="ghost"
                  size="sm"
                  theme={theme}
                  style={{ marginTop: spacing.md }}
                />
              </>
            )}

            {/* ── Result ── */}
            {result && (
              <Animated.View style={[styles.resultStack, cardSlide(resultAnim)]}>
                {/* 1. The learner's sentence */}
                <View style={[styles.section, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>Yazdığın cümle</Text>
                  <Text style={[styles.sentenceText, { color: theme.text }]}>"{sentence}"</Text>
                </View>

                {/* 2. Verdict — icon + text + tone.  Anything not verified by
                    the AI is labelled as the quick check it is. */}
                <View
                  style={[styles.verdict, { backgroundColor: statusColors.bg }]}
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={verdictA11yLabel}
                >
                  <Ionicons name={statusIcon} size={iconSize.lg} color={statusColors.fg} />
                  <View style={{ flex: 1 }}>
                    {!verifiedDetail && (
                      <Text style={[typography.label, { color: statusColors.fg, marginBottom: 2 }]}>{QUICK_CHECK_BADGE_TR}</Text>
                    )}
                    <Text style={[styles.verdictText, { color: theme.text }]}>{localVerdictText}</Text>
                  </View>
                </View>

                {/* 3. Local correction — only a correction assessCorrection accepted.
                    If the sentence has an error and no safe correction exists,
                    a correct-usage EXAMPLE is shown instead, labelled as such:
                    it is not a corrected version of the learner's sentence. */}
                {correctionDisplay?.localCorrected && (!detailedResult || result.status === 'fail') ? (
                  <View style={[styles.box, { backgroundColor: theme.primaryLight }]}>
                    <View style={styles.boxLabelRow}>
                      <Ionicons name="create-outline" size={14} color={theme.primary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                      <Text style={[styles.boxLabel, { color: theme.primary }]}>{correctionLabel(sentence, correctionDisplay.localCorrected)}</Text>
                    </View>
                    <Text style={[styles.boxText, { color: theme.text }]}>{correctionDisplay.localCorrected}</Text>
                  </View>
                ) : !detailedResult && result.status === 'fail' && result.usedTargetWord && (correctionDisplay?.examples.length ?? 0) > 0 ? (
                  <View style={[styles.box, { backgroundColor: theme.surfaceSecondary }]}>
                    <View style={styles.boxLabelRow}>
                      <Ionicons name="bulb-outline" size={14} color={theme.textSecondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                      <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>Örnek kullanım — senin cümlenin düzeltilmiş hali değil:</Text>
                    </View>
                    {correctionDisplay!.examples.map((ex, i) => (
                      <Text key={i} style={[styles.exampleSentence, { color: theme.text }]}>{ex}</Text>
                    ))}
                  </View>
                ) : null}

                {/* ── AI hata / timeout mesajı ── */}
                {!detailedResult && !isDetailedAnalyzing && aiError && (
                  <Notice
                    tone="warning"
                    icon="warning-outline"
                    theme={theme}
                    message="Detaylı analiz alınamadı. Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez. Devam edebilirsin."
                  />
                )}

                {/* ── Günlük Premium kotası dolu ── */}
                {isPremium && quotaActive && !detailedResult && !isDetailedAnalyzing && shouldAutoAnalyze(result, sentence) && (
                  <Notice
                    tone="info"
                    icon="information-circle-outline"
                    theme={theme}
                    message={
                      `Bugünkü ayrıntılı analiz sınırına ulaştın${quotaHit?.limit ? ` (${quotaHit.limit} cümle)` : ''}.`
                      + (quotaResetText ? ` Sınır ${quotaResetText} itibarıyla yenilenir.` : '')
                      + ' Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez.'
                    }
                  />
                )}

                {/* ── Ayrıntılı analiz geçici olarak kullanılamıyor (503) ── */}
                {aiDenial?.kind === 'unavailable' && !isDetailedAnalyzing && (
                  <Notice
                    tone="warning"
                    icon="cloud-offline-outline"
                    theme={theme}
                    message="Ayrıntılı analiz şu anda geçici olarak kullanılamıyor. Bu sonuç yalnızca hızlı kontrol; doğrulanmadığı için puan verilmez. Biraz sonra yeniden deneyebilirsin."
                  />
                )}

                {/* ── Premium artık etkin değil (402 / 403) ── */}
                {aiDenial?.kind === 'not_premium' && (
                  <Notice
                    tone="info"
                    icon="alert-circle-outline"
                    theme={theme}
                    message="Premium aboneliğin şu anda etkin görünmüyor, bu yüzden ayrıntılı analiz yapılamadı. Bu sonuç yalnızca hızlı kontrol."
                  />
                )}

                {/* ── Premium: detailed AI analysis button ── */}
                {isPremium && !verifiedDetail && !isDetailedAnalyzing && !quotaActive && !copied && (
                  <Button
                    title={aiError || aiDenial || detailedResult ? 'AI Analizini Yeniden Dene' : 'Detaylı AI Analizi Al'}
                    onPress={handleAiAnalysisTap}
                    variant="secondary"
                    size="sm"
                    theme={theme}
                    icon={<Ionicons name={aiError || aiDenial || detailedResult ? 'refresh' : 'sparkles'} size={16} color={theme.primary} />}
                  />
                )}

                {isDetailedAnalyzing && (
                  <View style={styles.loadingRow} accessible accessibilityLabel="Analiz ediliyor">
                    <ActivityIndicator size="small" color={theme.primary} />
                    <Text style={[styles.loadingText, { color: theme.textSecondary }]}>Analiz ediliyor…</Text>
                  </View>
                )}

                {/* 4–5. Explanation, safe correction and alternative */}
                {detailedResult && (
                  <AnalysisPanel
                    detailed={detailedResult}
                    theme={theme}
                    effectiveStatus={effectiveStatus}
                    displayFeedback={displayFeedback}
                    correction={correctionDisplay}
                    originalSentence={sentence}
                  />
                )}

                {/* 6. Puan */}
                {xpNotice && (
                  <Notice tone={xpNotice.tone} icon={xpNotice.icon} message={xpNotice.text} theme={theme} />
                )}

                {/* 7. Next step */}
                <View style={styles.resultActions}>
                  <Button
                    title={currentIndex + 1 < queue.length ? 'Sonraki Kelime' : 'Bitir'}
                    onPress={handleNext}
                    disabled={isDetailedAnalyzing}
                    theme={theme}
                  />
                  <Button
                    title="Yeniden Dene"
                    onPress={handleRetry}
                    disabled={isDetailedAnalyzing}
                    variant="outline"
                    theme={theme}
                  />
                </View>

                {/* ── Free: compact upsell + static example analysis ── */}
                {!isPremium && (
                  <View style={[styles.section, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={styles.boxLabelRow}>
                      <MaterialCommunityIcons name="crown-outline" size={18} color={theme.primary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                      <Text style={[styles.upsellTitle, { color: theme.text }]} accessibilityRole="header">
                        Ayrıntılı yapay zekâ analizi Premium ile
                      </Text>
                    </View>
                    <Text style={[styles.upsellText, { color: theme.textSecondary }]}>
                      Hızlı kontrol cihazında çalışır ve belirgin hataları arar. Ayrıntılı analiz: dilbilgisi, anlam ve doğallık geri bildirimi, Türkçe açıklamalar ve güvenli düzeltmeler.
                    </Text>
                    <Button
                      title="Premium'u incele"
                      onPress={() => navigation.navigate('Premium')}
                      variant="secondary"
                      size="sm"
                      theme={theme}
                    />
                    <Button
                      title={showDemo ? 'Örneği gizle' : 'Örnek analizi gör'}
                      onPress={() => setShowDemo(v => !v)}
                      variant="ghost"
                      size="sm"
                      theme={theme}
                    />
                  </View>
                )}

                {!isPremium && showDemo && (
                  <View style={[styles.demo, { borderColor: theme.border }]}>
                    <View style={[styles.exampleBadge, { backgroundColor: theme.primaryLight }]}>
                      <Text
                        style={[typography.label, { color: theme.primary }]}
                        maxFontSizeMultiplier={1.3}
                        accessibilityRole="header"
                        accessibilityLabel="Örnek"
                      >
                        ÖRNEK
                      </Text>
                    </View>
                    <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>
                      Örnek analiz — bu senin cümlen değil, Premium analizinin nasıl göründüğünü gösteren hazır bir örnek.
                    </Text>
                    <Text style={[styles.boxText, { color: theme.text }]}>
                      Hedef kelime: <Text style={{ fontWeight: '700' }}>{demo.targetWord}</Text>
                    </Text>
                    <Text style={[styles.sentenceText, { color: theme.text }]}>"{demo.sentence}"</Text>
                    <AnalysisPanel
                      detailed={demo.result}
                      title="Örnek analiz"
                      theme={theme}
                      effectiveStatus={demo.result.status}
                      displayFeedback={demo.result.shortFeedbackTr}
                      correction={demoCorrection}
                      originalSentence={demo.sentence}
                    />
                    <Button
                      title="Sonraki örnek"
                      onPress={() => setDemoIndex(i => i + 1)}
                      variant="ghost"
                      size="sm"
                      theme={theme}
                    />
                  </View>
                )}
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

function AnalysisPanel({ detailed, title, theme, effectiveStatus, displayFeedback, correction, originalSentence }: {
  detailed:        DetailedAnalysisResult;
  /** Header for a verified result (default "AI Analizi"). */
  title?:          string;
  theme:           ReturnType<typeof getTheme>;
  effectiveStatus: 'perfect' | 'partial' | 'fail';
  displayFeedback: string;
  correction:      Pick<CorrectionDisplay, 'panelCorrected' | 'alternative' | 'examples'> | null;
  /** The learner's sentence — the label of a correction depends on what changed. */
  originalSentence: string;
}) {
  const scoreColors = toneColors(theme, detailed.score >= 85 ? 'success' : detailed.score >= 65 ? 'warning' : 'error');
  return (
    <View
      style={[
        styles.section,
        detailed.verified
          ? { backgroundColor: theme.surface, borderColor: theme.cardBorder, borderWidth: 1.5 }
          : { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      {/* Panel header + score.  A verified evaluation gets the brand mark;
          anything unverified stays visibly plain. */}
      <View style={styles.panelHeader}>
        <View style={[styles.boxLabelRow, { flex: 1 }]}>
          {detailed.verified ? (
            <View
              style={[styles.panelMark, { backgroundColor: theme.primaryFill }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Ionicons name="sparkles" size={14} color={theme.onPrimary} />
            </View>
          ) : (
            <Ionicons name="flash-outline" size={16} color={theme.textSecondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          )}
          <Text
            style={[detailed.verified ? styles.panelTitleVerified : styles.panelTitle, { color: detailed.verified ? theme.text : theme.textSecondary }]}
            accessibilityRole="header"
          >
            {detailed.verified ? (title ?? 'AI Analizi') : 'Hızlı kontrol — AI değerlendirmesi alınamadı'}
          </Text>
        </View>
        {/* A score is shown only for a verified evaluation. */}
        {detailed.verified && (
          <View style={[styles.scoreBadge, { backgroundColor: scoreColors.bg }]}>
            <Text style={[styles.scoreBadgeText, { color: scoreColors.fg }]} maxFontSizeMultiplier={1.3}>
              Kalite: {detailed.score}/100
            </Text>
          </View>
        )}
      </View>

      {/* AI / LT corrected sentence — shown before the explanation and the
          issue list so the user sees "what's correct" before "why it's wrong".
          CORRECTION RELIABILITY GATE: only what decideCorrectionDisplay passed. */}
      {correction?.panelCorrected && (
        <View style={[styles.box, { backgroundColor: theme.primaryLight }]}>
          <View style={styles.boxLabelRow}>
            <Ionicons
              name={detailed.correctionType === 'rewrite' ? 'refresh-outline' : 'create-outline'}
              size={14}
              color={theme.primary}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={[styles.boxLabel, { color: theme.primary }]}>
              {correctionLabel(originalSentence, correction.panelCorrected)}
            </Text>
          </View>
          <Text style={[styles.boxText, { color: theme.text }]}>{correction.panelCorrected}</Text>
        </View>
      )}

      {/* Turkish feedback — with false-praise guard:
          never show positive message when the verdict is bad. */}
      <Text style={[styles.panelFeedback, { color: theme.text }]}>
        {(() => {
          if (!detailed.verified) {
            return 'Cümlen şu an AI ile değerlendirilemedi. Aşağıdakiler yalnızca otomatik kontrollerin bulguları; cümle doğrulanmadığı için puan verilmez.';
          }
          const fb = detailed.shortFeedbackTr;
          const isDowngraded = effectiveStatus === 'partial' || effectiveStatus === 'fail';
          if (isDowngraded && /great|perfect|excellent|awesome|well done|harika|mükemmel/i.test(fb)) {
            return effectiveStatus === 'partial'
              ? 'Cümlende yapısal sorun var. Aşağıdaki geri bildirimi kontrol et.'
              : 'Cümle önemli değişiklikler gerektiriyor. Yeniden dene.';
          }
          return fb;
        })()}
      </Text>

      {/* More natural alternative. */}
      {correction?.alternative && (
        <View style={[styles.box, { backgroundColor: theme.surfaceSecondary }]}>
          <View style={styles.boxLabelRow}>
            <Ionicons name="bulb-outline" size={14} color={theme.textSecondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>Alternatif — daha doğal bir ifade:</Text>
          </View>
          <Text style={[styles.exampleSentence, { color: theme.text }]}>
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
        <View style={[styles.box, { backgroundColor: theme.surfaceSecondary }]}>
          <View style={styles.boxLabelRow}>
            <Ionicons name="bulb-outline" size={14} color={theme.textSecondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={[styles.boxLabel, { color: theme.textSecondary }]}>Örnek kullanım — senin cümlenin düzeltilmiş hali değil:</Text>
          </View>
          {correction!.examples.map((ex, i) => (
            <Text key={i} style={[styles.exampleSentence, { color: theme.text }]}>• {ex}</Text>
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
              <View
                key={i}
                style={styles.issueRow}
                accessible
                accessibilityLabel={`${
                  issue.severity === 'error'   ? 'Hata' :
                  issue.severity === 'warning' ? 'Uyarı' : 'Öneri'
                }: ${issue.messageTr}`}
              >
                <Ionicons
                  name={
                    issue.severity === 'error'   ? 'close-circle' :
                    issue.severity === 'warning' ? 'warning'      : 'bulb-outline'
                  }
                  size={16}
                  color={
                    issue.severity === 'error'   ? theme.incorrect :
                    issue.severity === 'warning' ? theme.warning   : theme.primary
                  }
                  style={{ marginTop: 1 }}
                />
                <Text style={[styles.issueText, {
                  color: issue.severity === 'error'   ? theme.incorrect :
                         issue.severity === 'warning' ? theme.warning   : theme.textSecondary,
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
  centered: { justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  centerText: { textAlign: 'center' },

  scroll: { paddingHorizontal: spacing.md + 4, paddingTop: spacing.sm, paddingBottom: spacing.xl },

  // ── Target word ──
  targetReminder: {
    ...typography.caption,
    paddingHorizontal: spacing.md + 4, // the list's inset
    paddingBottom: spacing.xs,
  },
  wordCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.md,
    alignItems: 'center',
    gap: 6,
  },
  meaningRow: {
    flexDirection: 'row', flexWrap: 'wrap',
    alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
  },
  translationText: { ...typography.bodyBold, fontSize: 17 },
  posChip: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.full },
  exampleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: spacing.xs },
  exampleText: { fontSize: 13, lineHeight: 18, fontStyle: 'italic', flexShrink: 1 },
  hintButton: { alignSelf: 'center', marginTop: -spacing.sm, marginBottom: spacing.xs },

  // ── Input ──
  input: {
    ...typography.body,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 12,
    minHeight: 96,
    marginBottom: spacing.md,
  },

  // ── Result ──
  resultStack: { gap: spacing.md, paddingBottom: spacing.sm },
  section: {
    borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md, gap: spacing.sm,
  },
  sentenceText: { fontSize: 16, lineHeight: 23, fontStyle: 'italic' },
  verdict: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    borderRadius: radius.md, padding: spacing.md,
  },
  verdictText: { ...typography.bodyBold },
  box: { borderRadius: radius.sm, padding: 12, gap: spacing.xs },
  boxLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  boxLabel: { ...typography.caption, fontFamily: 'Inter_600SemiBold', fontWeight: '600', flexShrink: 1 },
  boxText: { ...typography.body, fontSize: 15, lineHeight: 22 },
  exampleSentence: { fontSize: 15, lineHeight: 22, fontStyle: 'italic' },

  loadingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    minHeight: minTouch,
  },
  loadingText: { ...typography.caption, fontSize: 14 },

  resultActions: { gap: spacing.sm },

  upsellTitle: { ...typography.bodyBold, fontSize: 15, flexShrink: 1 },
  upsellText: { ...typography.caption, fontSize: 14, lineHeight: 20 },
  demo: {
    borderRadius: radius.md, borderWidth: 1,
    padding: spacing.md, gap: spacing.sm,
  },
  exampleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm, paddingVertical: 3,
    borderRadius: radius.full,
  },

  // ── Finish screen ──
  xpSummary: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: 12,
    borderRadius: radius.full, marginBottom: spacing.xl,
  },
  xpSummaryText: { ...typography.h4 },
  finishActions: { gap: spacing.sm, alignSelf: 'stretch' },

  // ── Detailed analysis panel ──
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  panelTitle: { ...typography.caption, fontFamily: 'Inter_700Bold', fontWeight: '700', flexShrink: 1 },
  panelTitleVerified: { ...typography.bodyBold, fontFamily: 'Inter_700Bold', fontWeight: '700', flexShrink: 1 },
  panelMark: {
    width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
  },
  scoreBadge: {
    paddingHorizontal: spacing.sm, paddingVertical: 3,
    borderRadius: radius.full,
  },
  scoreBadgeText: { ...typography.caption, fontFamily: 'Inter_700Bold', fontWeight: '700' },
  panelFeedback: { ...typography.body, fontSize: 15, lineHeight: 22 },
  issueList: { gap: spacing.sm },
  issueRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  issueText: { ...typography.caption, fontSize: 14, lineHeight: 20, flex: 1 },
});
