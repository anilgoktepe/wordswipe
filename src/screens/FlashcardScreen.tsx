import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  Animated,
  Dimensions,
  PanResponder,
  Platform,
  Pressable,
  Modal,
  BackHandler,
  Image,
  ScrollView,
  type ScrollViewInstance,
} from 'react-native';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApp } from '../context/AppContext';
import { Word, PartOfSpeech } from '../data/vocabulary';
import { getTheme, toneColors, exampleWell, brand, spacing, radius, typography, elevation, minTouch } from '../utils/theme';
import { BrandSurface } from '../components/BrandSurface';
import { ModalScroll } from '../components/ModalScroll';
import { ProgressBar } from '../components/ProgressBar';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useTextWidths, useRevealAfterMeasure } from '../hooks/useTextWidths';
import { rowFits, DIALOG_MAX_SCALE, FIXED_COPY_MAX_SCALE } from '../utils/textFit';
import { SoundService } from '../utils/sound';
import { cardsSummaryExitEndsFirstSession, type SessionFocus } from '../utils/adPolicy';
import { cardSessionIsStudy } from '../utils/studyActivity';
import { highlightTarget } from '../utils/exampleHighlight';
import { createCrossingTracker, createDecisionLatch, type DecisionLatch } from '../utils/flashcardGesture';
import { cardsSeen } from '../utils/activeLesson';
import { useLessonStart } from '../hooks/useLessonStart';
import { getUiLang, t, tn } from '../i18n/strings';
import { LANGUAGE_NAMES, wordMeaningLang } from '../i18n/languages';

function haptic(type: 'light' | 'medium' | 'success' | 'warning') {
  if (Platform.OS === 'web') return;
  try {
    if (type === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (type === 'warning') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else if (type === 'medium') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch (_) {}
}

const { width, height } = Dimensions.get('window');
const CARD_WIDTH = width - spacing.lg * 2;
const SWIPE_THRESHOLD = width * 0.25;
// The swipe label "arms" over the last 6 % before the threshold: it jumps from
// a preview to full strength (and, with motion, grows) exactly where a release
// starts to count, so the line is visible as well as felt (one haptic).
const ARM_START = SWIPE_THRESHOLD * 0.94;
const CARD_RADIUS = radius.lg;
// The deck is a bounded surface (its height is capped, see MAX_CARD_HEIGHT), so
// the text around it is capped like the card text (1.3).  Uncapped, at the
// largest accessibility size the hints covered the word and the button labels
// broke mid-word (measured on iPhone SE).
const CHROME_MAX_SCALE = 1.5;
// A summary stat's padding (md) and 1 pt border on each side.
const SUMMARY_STAT_CHROME = 2 * spacing.md + 2;

// Read at render: t() follows the UI language.
const posLabelOf = (pos: PartOfSpeech): string | null => (pos === 'other' ? null : t(`word.pos.${pos}` as const));

const levelLabelOf = (level: 'easy' | 'medium' | 'hard'): string => t(`word.level.${level}` as const);

// ─── SpeakButton ─────────────────────────────────────────────────────────────

const SpeakButton: React.FC<{ word: string; theme: ReturnType<typeof getTheme>; reduceMotion: boolean; onBrand?: boolean }> = ({ word, theme, reduceMotion, onBrand }) => {
  const [speaking, setSpeaking] = useState(false);
  const scaleAnim  = useRef(new Animated.Value(1)).current;
  const pulseAnim  = useRef(new Animated.Value(1)).current;
  const pulseLoop  = useRef<Animated.CompositeAnimation | null>(null);
  const cooldown   = useRef(false);

  // Cleanup on unmount or word change
  useEffect(() => {
    return () => {
      Speech.stop();
      pulseLoop.current?.stop();
    };
  }, [word]);

  const startPulse = () => {
    if (reduceMotion) return;
    pulseLoop.current?.stop();
    pulseAnim.setValue(1);
    pulseLoop.current = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.22, duration: 520, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1.00, duration: 520, useNativeDriver: true }),
      ]),
    );
    pulseLoop.current.start();
  };

  const stopPulse = () => {
    pulseLoop.current?.stop();
    pulseLoop.current = null;
    Animated.spring(pulseAnim, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 0 }).start();
  };

  const handlePress = () => {
    if (cooldown.current) return;
    cooldown.current = true;
    setTimeout(() => { cooldown.current = false; }, 400);

    // Press-down scale (a bounce, so not with Reduce Motion)
    if (!reduceMotion) Animated.sequence([
      Animated.spring(scaleAnim, { toValue: 0.82, useNativeDriver: true, speed: 60, bounciness: 0 }),
      Animated.spring(scaleAnim, { toValue: 1,    useNativeDriver: true, speed: 40, bounciness: 8 }),
    ]).start();

    if (speaking) {
      Speech.stop();
      setSpeaking(false);
      stopPulse();
      return;
    }

    // Stop any previous speech, then speak
    Speech.stop();
    setSpeaking(true);
    startPulse();
    haptic('light');

    Speech.speak(word, {
      language: 'en-US',
      rate: 0.85,
      pitch: 1.0,
      onDone:  () => { setSpeaking(false); stopPulse(); },
      onError: () => { setSpeaking(false); stopPulse(); },
      onStopped: () => { setSpeaking(false); stopPulse(); },
    });
  };

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('flashcard.speak')}
      accessibilityState={{ selected: speaking }}
      style={styles.speakHitArea}
    >
      {/* Outer pulse ring — only visible while speaking */}
      <Animated.View
        style={[
          styles.speakRing,
          {
            backgroundColor: speaking ? (onBrand ? brand.tint : theme.primaryLight) : 'transparent',
            transform: [{ scale: speaking ? pulseAnim : 1 }],
          },
        ]}
      />
      {/* Icon button */}
      <Animated.View
        style={[
          styles.speakBtn,
          {
            backgroundColor: onBrand
              ? (speaking ? brand.onBrand : brand.tint)
              : (speaking ? theme.primaryFill : theme.surfaceSecondary),
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <Ionicons
          name={speaking ? 'volume-high' : 'volume-medium-outline'}
          size={20}
          color={onBrand
            ? (speaking ? brand.gradient[0] : brand.onBrand)
            : (speaking ? theme.onPrimary : theme.textSecondary)}
        />
      </Animated.View>
    </Pressable>
  );
};

interface Props {
  navigation: any;
  /** Set for sessions that use no daily right and are not saved (A1 / A10). */
  route?: { params?: { kind?: 'redo' | 'practice'; focus?: SessionFocus } };
}

// VoiceOver custom actions on the flip control: the same decisions as the
// buttons and the swipe, without the gesture.
const frontA11yActions = () => [
  { name: 'know', label: t('flashcard.know') },
  { name: 'learn', label: t('flashcard.learn') },
  { name: 'flip', label: t('flashcard.flip') },
];
const backA11yActions = () => [
  { name: 'know', label: t('flashcard.know') },
  { name: 'learn', label: t('flashcard.learn') },
  { name: 'flip', label: t('flashcard.flipBack') },
];

const FlashCard: React.FC<{
  word: Word;
  theme: ReturnType<typeof getTheme>;
  isTop: boolean;
  cardHeight: number;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  onKnow: () => void;
  onLearn: () => void;
  /** One decision per card, shared with the buttons and "Teste geç". */
  decisionLatch: DecisionLatch;
  swipeCommand: 'left' | 'right' | null;
  onSwipeCommandDone: () => void;
  reduceMotion: boolean;
}> = ({ word, theme, isTop, cardHeight, onSwipeLeft, onSwipeRight, onKnow, onLearn, decisionLatch, swipeCommand, onSwipeCommandDone, reduceMotion }) => {
  const [flipped, setFlipped] = useState(false);
  // Long examples (vocabulary median is ~145 characters with the translation)
  // can exceed the card at large text sizes, so the back face scrolls — but
  // only when its content really overflows; otherwise the card behaves exactly
  // as before.  The source word always stays on the back (it used to be hidden
  // above fontScale 1.4); at accessibility sizes the back scrolls instead.
  const backScrollRef = useRef<ScrollViewInstance>(null);
  const [backViewportH, setBackViewportH] = useState(0);
  const [backContentH, setBackContentH] = useState(0);
  const backScrolls = backViewportH > 0 && backContentH > backViewportH + 1;
  useEffect(() => {
    if (flipped && backScrolls) backScrollRef.current?.flashScrollIndicators();
  }, [flipped, backScrolls]);
  const flipAnim = useRef(new Animated.Value(0)).current;
  const pan = useRef(new Animated.ValueXY()).current;

  // The PanResponder is created once per card, so it reads the latest props
  // through refs (it used to keep the first render's handlers).
  const latest = useRef({ onSwipeLeft, onSwipeRight, onSwipeCommandDone, reduceMotion, verticalScrolls: false });
  latest.current = { onSwipeLeft, onSwipeRight, onSwipeCommandDone, reduceMotion, verticalScrolls: flipped && backScrolls };
  const crossing = useRef(createCrossingTracker(SWIPE_THRESHOLD)).current;

  // Runs only when a command arrives.  Re-running on a new handler identity
  // restarted the animation, and the interrupted one still advanced the deck.
  useEffect(() => {
    if (!swipeCommand || !isTop) return;
    const toX = swipeCommand === 'left' ? -width * 1.5 : width * 1.5;
    Animated.timing(pan, {
      toValue: { x: toX, y: 0 },
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      const h = latest.current;
      h.onSwipeCommandDone();
      if (swipeCommand === 'left') h.onSwipeLeft();
      else h.onSwipeRight();
    });
  }, [swipeCommand, isTop, pan]);

  const flipCard = () => {
    if (!isTop) return;
    SoundService.playFlip();
    Speech.stop();
    if (reduceMotion) {
      flipAnim.setValue(flipped ? 0 : 1);
    } else {
      Animated.spring(flipAnim, {
        toValue: flipped ? 0 : 1,
        useNativeDriver: true,
        tension: 80,
        friction: 8,
      }).start();
    }
    setFlipped(!flipped);
  };

  const onA11yAction = (e: { nativeEvent: { actionName: string } }) => {
    switch (e.nativeEvent.actionName) {
      case 'know': onKnow(); break;
      case 'learn': onLearn(); break;
      case 'flip': flipCard(); break;
    }
  };

  const panResponder = useRef(
    PanResponder.create({
      // A decided card (flying off, or a button's command running) takes no
      // new gesture.  A mostly horizontal move claims the card.  A vertical
      // move stays a scroll on a back face that scrolls; anywhere else the
      // card claims it too (it springs back, nothing is decided), so a drag
      // never ends as a tap that flips the card.
      onStartShouldSetPanResponder: () => isTop && !decisionLatch.held,
      onMoveShouldSetPanResponder: (_, gs) => {
        if (!isTop || decisionLatch.held) return false;
        if (Math.abs(gs.dx) > 5 && Math.abs(gs.dx) > Math.abs(gs.dy)) return true;
        return !latest.current.verticalScrolls && Math.abs(gs.dy) > 8;
      },
      onPanResponderGrant: () => crossing.reset(),
      onPanResponderMove: (_, gs) => {
        // Decided elsewhere mid-drag (a button, VoiceOver): that command owns
        // the card now; moving it would cut its animation short.
        if (decisionLatch.held) return;
        pan.setValue({ x: gs.dx, y: gs.dy * 0.2 });
        if (crossing.update(gs.dx)) haptic('light');
      },
      onPanResponderRelease: (_, gs) => {
        if (decisionLatch.held) return;
        const side = gs.dx > SWIPE_THRESHOLD ? 'right' : gs.dx < -SWIPE_THRESHOLD ? 'left' : null;
        if (side) {
          decisionLatch.claim();
          Speech.stop();
          if (side === 'right') {
            haptic('light');
          } else {
            haptic('success');
            SoundService.playCorrect();
          }
          Animated.timing(pan, {
            toValue: { x: (side === 'right' ? 1 : -1) * width * 1.5, y: gs.dy },
            duration: 280,
            useNativeDriver: true,
          }).start(() => {
            if (side === 'right') latest.current.onSwipeRight();
            else latest.current.onSwipeLeft();
          });
        } else {
          springBack();
        }
      },
      // Taken away mid-drag (system gesture, scroll): go back, decide nothing.
      onPanResponderTerminate: () => {
        if (!decisionLatch.held) springBack();
      },
    })
  ).current;

  function springBack() {
    if (latest.current.reduceMotion) {
      Animated.timing(pan, { toValue: { x: 0, y: 0 }, duration: 150, useNativeDriver: true }).start();
    } else {
      Animated.spring(pan, {
        toValue: { x: 0, y: 0 },
        useNativeDriver: true,
        tension: 100,
        friction: 8,
      }).start();
    }
  }

  const rotate = pan.x.interpolate({
    inputRange: [-width / 2, 0, width / 2],
    outputRange: ['-10deg', '0deg', '10deg'],
  });

  const frontOpacity = flipAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1, 0, 0],
  });
  const backOpacity = flipAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 0, 1],
  });
  const frontRotate = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  const backRotate = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['180deg', '360deg'],
  });

  const leftIndicatorOpacity = pan.x.interpolate({
    inputRange: [-SWIPE_THRESHOLD, -ARM_START, 0],
    outputRange: [1, 0.55, 0],
    extrapolate: 'clamp',
  });
  const rightIndicatorOpacity = pan.x.interpolate({
    inputRange: [0, ARM_START, SWIPE_THRESHOLD],
    outputRange: [0, 0.55, 1],
    extrapolate: 'clamp',
  });
  const leftIndicatorScale = pan.x.interpolate({
    inputRange: [-SWIPE_THRESHOLD, -ARM_START],
    outputRange: [1.12, 1],
    extrapolate: 'clamp',
  });
  const rightIndicatorScale = pan.x.interpolate({
    inputRange: [ARM_START, SWIPE_THRESHOLD],
    outputRange: [1, 1.12],
    extrapolate: 'clamp',
  });

  const success = toneColors(theme, 'success');
  const learnTone = toneColors(theme, 'primary');
  const well = exampleWell(theme);
  const posLabel = word.partOfSpeech ? posLabelOf(word.partOfSpeech) : null;
  const exampleSegments = highlightTarget(word.example, word.word, word.partOfSpeech);
  // Front = the brand surface (WordSwipe's signature card); back = a raised
  // study face, so the two sides never look alike.  In dark mode the raised
  // tone and its 3:1 edge keep the card apart from the page (it was 1.11:1).
  const backFace = { backgroundColor: theme.surfaceRaised, borderColor: theme.surfaceRaisedBorder };

  return (
    <Animated.View
      {...(isTop ? panResponder.panHandlers : {})}
      style={[
        styles.cardWrapper,
        { height: cardHeight },
        // Seen edge-on mid-flip, so it matches the back face.
        { backgroundColor: theme.surfaceRaised },
        isTop && {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            // The tilt is decoration: none with Reduce Motion.
            ...(reduceMotion ? [] : [{ rotate }]),
          ],
        },
      ]}
    >
      {isTop && (
        <>
          {/* Each pill sits on the trailing corner of its swipe (left swipe →
              top-right), so it stays on screen while the threshold emphasis
              plays; on the leading corner it left the screen first. */}
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swipeLabel,
              styles.swipeLabelRight,
              {
                backgroundColor: success.bg,
                borderColor: success.fg,
                opacity: leftIndicatorOpacity,
                transform: reduceMotion ? [] : [{ scale: leftIndicatorScale }],
              },
            ]}
          >
            <Ionicons name="checkmark" size={14} color={success.fg} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.swipeLabelText, { color: success.fg }]}>{t('flashcard.know')}</Text>
          </Animated.View>
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swipeLabel,
              styles.swipeLabelLeft,
              {
                backgroundColor: learnTone.bg,
                borderColor: learnTone.fg,
                opacity: rightIndicatorOpacity,
                transform: reduceMotion ? [] : [{ scale: rightIndicatorScale }],
              },
            ]}
          >
            <Ionicons name="book-outline" size={14} color={learnTone.fg} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.swipeLabelText, { color: learnTone.fg }]}>{t('flashcard.learn')}</Text>
          </Animated.View>
        </>
      )}

      <TouchableOpacity activeOpacity={1} onPress={flipCard} accessible={false} style={{ flex: 1 }}>
        <Animated.View
          pointerEvents={flipped ? 'none' : 'auto'}
          accessibilityElementsHidden={flipped}
          importantForAccessibility={flipped ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.card,
            styles.cardFront,
            {
              opacity: frontOpacity,
              transform: [{ rotateY: frontRotate }],
              backfaceVisibility: 'hidden',
            },
          ]}
        >
          <BrandSurface style={StyleSheet.absoluteFill} />
          <Pressable
            onPress={flipCard}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.flip')}
            accessibilityHint={t('flashcard.flipHint', { lang: LANGUAGE_NAMES[getUiLang()][wordMeaningLang(word) ?? 'tr'] })}
            accessibilityActions={frontA11yActions()}
            onAccessibilityAction={onA11yAction}
            hitSlop={{ top: 14, bottom: 14, left: 24, right: 24 }}
            style={styles.tapHintRow}
          >
            <Ionicons name="sync-outline" size={14} color={brand.onBrandSecondary} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} numberOfLines={1} style={[styles.tapHint, { color: brand.onBrandSecondary }]}>{t('flashcard.tapToFlip')}</Text>
          </Pressable>
          {/* Vocabulary entries are single words (longest 14 letters): one line,
              shrunk to fit, so "infrastructure" never breaks mid-word on an SE.
              A custom phrase may wrap between its words. */}
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.3}
            numberOfLines={/\s/.test(word.word.trim()) ? 2 : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            style={[styles.wordText, styles.frontWord]}
          >
            {word.word}
          </Text>
          <SpeakButton word={word.word} theme={theme} reduceMotion={reduceMotion} onBrand />
          <View style={[styles.chipRow, styles.frontChips]}>
            {posLabel ? (
              <View style={[styles.chip, { backgroundColor: brand.tint }]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, { color: brand.onBrand }]}>{posLabel}</Text>
              </View>
            ) : null}
            {/* A personal word's level is the add form's default, not the user's choice. */}
            {word.source !== 'custom' ? (
              <View style={[styles.chip, { backgroundColor: brand.tint }]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, { color: brand.onBrand }]}>
                  {levelLabelOf(word.level)}
                </Text>
              </View>
            ) : null}
          </View>
        </Animated.View>

        <Animated.View
          pointerEvents={flipped ? 'auto' : 'none'}
          accessibilityElementsHidden={!flipped}
          importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
          style={[
            styles.card,
            styles.cardBack,
            backFace,
            {
              opacity: backOpacity,
              transform: [{ rotateY: backRotate }],
              backfaceVisibility: 'hidden',
            },
          ]}
        >
          {/* In the flow (not absolute) on the back, so the word below can
              never slide under it at large text sizes. */}
          <Pressable
            onPress={flipCard}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.flipBack')}
            accessibilityActions={backA11yActions()}
            onAccessibilityAction={onA11yAction}
            hitSlop={{ top: 14, bottom: 14, left: 24, right: 24 }}
            style={[styles.tapHintRow, styles.tapHintRowBack]}
          >
            <Ionicons name="sync-outline" size={14} color={theme.textSecondary} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} numberOfLines={1} style={[styles.tapHint, { color: theme.textSecondary }]}>{t('flashcard.tapToReturn')}</Text>
          </Pressable>
          <ScrollView
            ref={backScrollRef}
            style={styles.backScroll}
            contentContainerStyle={styles.backScrollContent}
            scrollEnabled={backScrolls}
            showsVerticalScrollIndicator={backScrolls}
            alwaysBounceVertical={false}
            onLayout={e => setBackViewportH(e.nativeEvent.layout.height)}
            onContentSizeChange={(_, h) => setBackContentH(h)}
          >
            {/* A ScrollView inside the card's Touchable only scrolls when its
                content claims the touch.  It does so only when it overflows, so
                short cards still flip on a tap anywhere. */}
            <View style={styles.backScrollInner} onStartShouldSetResponder={() => backScrolls}>
              <View style={styles.backWordRow}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.backWord, { color: well.ink }]}>{word.word}</Text>
                {posLabel ? (
                  <View style={[styles.chip, styles.backChip, { backgroundColor: well.bg, borderColor: well.line }]}>
                    <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, { color: well.ink }]}>{posLabel}</Text>
                  </View>
                ) : null}
              </View>
              {/* Same rule as the front word: a one-word meaning (pt-BR "consequentemente")
                  stays on one line, shrunk to fit; a phrase wraps between its words. */}
              <Text
                maxFontSizeMultiplier={1.3}
                numberOfLines={/\s/.test(word.translation.trim()) ? undefined : 1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
                style={[styles.meaningText, { color: theme.text }]}
              >
                {word.translation}
              </Text>
              <View style={[styles.sentenceBg, { backgroundColor: well.bg, borderColor: well.line }]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.sentenceText, { color: theme.text }]}>
                  "{exampleSegments.map((seg, i) => (
                    <Text key={i} style={seg.target ? [styles.sentenceTarget, { color: well.ink }] : undefined}>{seg.text}</Text>
                  ))}"
                </Text>
                {word.exampleTr ? (
                  <Text maxFontSizeMultiplier={1.3} style={[styles.exampleTrText, { color: theme.textSecondary }]}>"{word.exampleTr}"</Text>
                ) : null}
              </View>
            </View>
          </ScrollView>
        </Animated.View>
      </TouchableOpacity>
    </Animated.View>
  );
};

export const FlashcardScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch, getDailyWords } = useApp();
  // A lesson started (or resumed) from Home is saved and resumes at its card
  // (A10).  Redo and practice sessions pass their kind and are not saved.
  const transientKind = route?.params?.kind;
  const lessonRef = useRef(transientKind || state.activeLesson?.quiz ? null : state.activeLesson);
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const [currentIndex, setCurrentIndex] = useState(() =>
    lessonRef.current ? Math.min(lessonRef.current.cardIndex, Math.max(state.sessionWords.length - 1, 0)) : 0);
  const [swipeCommand, setSwipeCommand] = useState<'left' | 'right' | null>(null);
  const [showExitModal, setShowExitModal] = useState(false);
  const [showKnowHintModal, setShowKnowHintModal] = useState(false);
  const [showSwipeHint, setShowSwipeHint] = useState(!state.hasSeenSwipeHint);
  const swipeHintAnim = useRef(new Animated.Value(0)).current;
  const knowHintFromSwipeRef = useRef(false);
  // One decision per card: the first of a button, a swipe release, a
  // VoiceOver action or "Teste geç" wins, so a fast double tap or a tap during
  // the fly-off cannot advance (or open the quiz) twice.  Released when the
  // next card is on top, and when this screen is shown again (the stack can
  // keep it under a later screen), so its buttons never stay dead.
  const decisionLatch = useRef(createDecisionLatch()).current;
  useEffect(() => { decisionLatch.release(); }, [currentIndex, decisionLatch]);
  useEffect(() => navigation.addListener('focus', () => decisionLatch.release()), [navigation, decisionLatch]);
  // The card takes the room the card area really has (it is measured: large
  // text grows the chrome around it), capped so a tall phone gets no poster.
  const [cardAreaH, setCardAreaH] = useState(0);
  const cardHeight = Math.max(MIN_CARD_HEIGHT, Math.min(cardAreaH - CARD_STACK_ROOM, MAX_CARD_HEIGHT));
  // The first-time swipe hint and the helper line share one slot.  Its height
  // is kept after the hint fades, so the card and the buttons do not jump
  // under the finger (they moved ~42 pt before).
  const [hintSlotH, setHintSlotH] = useState(0);

  const words = state.sessionWords.length > 0 ? state.sessionWords : getDailyWords();

  // Tracks the self-rating the user gave each word during the flashcard phase.
  // Passed to QuizScreen so the SRS policy can account for (un)confidence.
  const selfRatingsRef = useRef<Record<number, 'know' | 'dont_know'>>({});
  // End of the deck (WordSwipe Global, decision 2026-12-15): a summary, not a
  // forced quiz.  Counts are of the cards really seen; nothing here writes
  // progress, XP or mastery.
  const [summary, setSummary] = useState<{ studied: number; known: number; counts: boolean } | null>(null);
  // Leaving a summary that counts ends the first session (as leaving Results
  // does) — unless it is left into its own quiz, whose Results end it then.
  const summaryExitRef = useRef<'home' | 'more' | 'quiz'>('home');
  const summaryCounts = summary?.counts ?? false;
  // The two summary stats sit side by side only while each label's longest
  // word fits half the row; at large text sizes they stack ("Çalışı/lan kart"
  // broke mid-word at the largest size).
  const statLabels = [t('summary.studied'), t('summary.known')];
  const statWidths = useTextWidths(statLabels, styles.summaryLabel);
  const [statsWidth, setStatsWidth] = useState(0);
  const measuredStats = statWidths.measured(statLabels);
  const statsReady = measuredStats !== null && statsWidth > 0;
  const statsVisible = useRevealAfterMeasure(statsReady, statLabels.join('|'), summary !== null);
  const statsInRow = statsReady && rowFits(measuredStats!, statsWidth, 2, spacing.sm, SUMMARY_STAT_CHROME);
  useEffect(() => {
    if (!summaryCounts) return;
    summaryExitRef.current = 'home';
    return () => {
      if (summaryCounts && cardsSummaryExitEndsFirstSession(summaryExitRef.current)) dispatch({ type: 'COMPLETE_FIRST_SESSION' });
    };
  }, [summaryCounts, dispatch]);
  // Back from the optional quiz (left unfinished) to the summary: leaving the
  // summary now ends the first session again.
  useEffect(() => navigation.addListener('focus', () => { summaryExitRef.current = 'home'; }), [navigation]);
  const lessonStart = useLessonStart();

  // No dictionary prefetch (Phase 1.1): nothing showed its result, and it
  // sent every card's word — personal words too — to a third-party API.

  // Intercept Android hardware back button
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowExitModal(true);
      return true; // consume the event
    });
    return () => sub.remove();
  }, []);

  // Intercept iOS gesture / React Navigation back (beforeRemove fires before pop)
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e: any) => {
      // Only intercept default back actions (gesture / header back).
      // navigate() and replace() have their own e.data.action.type.
      if (e.data.action.type !== 'GO_BACK') return;
      e.preventDefault();
      setShowExitModal(true);
    });
    return unsub;
  }, [navigation]);

  useEffect(() => {
    if (!showSwipeHint) return;
    Animated.timing(swipeHintAnim, { toValue: 1, duration: 350, useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(swipeHintAnim, { toValue: 0, duration: reduceMotionRef.current ? 0 : 400, useNativeDriver: true }).start(() => {
        setShowSwipeHint(false);
        dispatch({ type: 'MARK_SWIPE_HINT_SEEN' });
      });
    }, 3000);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markKnowHintSeen = useCallback(() => {
    if (!state.hasSeenKnowHint) {
      dispatch({ type: 'MARK_KNOW_HINT_SEEN' });
    }
  }, [state.hasSeenKnowHint, dispatch]);

  // Only the cards the user met count (product decision 2026-12-13):
  // FINISH_CARDS narrows the session words (an optional quiz asks these) and
  // the last-lesson list to them; the unseen words stay new for later lessons.
  // The cards finish the lesson (no forced quiz since 2026-12-15), so a lesson
  // left from the summary never resumes as a quiz.
  const finishLesson = useCallback((seenUpToIndex: number) => {
    const seenWords = cardsSeen(words, seenUpToIndex, cardAreaH > 0);
    if (seenWords.length === 0) return;
    dispatch({ type: 'FINISH_CARDS', id: lessonRef.current?.id, words: seenWords });
    if (lessonRef.current) dispatch({ type: 'FINISH_LESSON', id: lessonRef.current.id });
    // A study day (utils/studyActivity): the deck finished or enough cards met.
    const counts = cardSessionIsStudy(seenWords.length, words.length);
    if (counts) dispatch({ type: 'UPDATE_STREAK' });
    const known = seenWords.filter(w => selfRatingsRef.current[w.id] === 'know').length;
    haptic('success');
    setSummary({ studied: seenWords.length, known, counts });
  }, [words, cardAreaH, dispatch]);

  // Optional quiz on the cards just seen.  XP and streak are awarded in
  // QuizScreen after validated learning — not here.
  const openSummaryQuiz = useCallback(() => {
    summaryExitRef.current = 'quiz';
    navigation.navigate('Quiz', {
      selfRatings: selfRatingsRef.current,
      source: 'lesson',
      kind: transientKind ?? lessonRef.current?.kind,
      focus: route?.params?.focus,
    });
  }, [navigation, transientKind, route?.params?.focus]);

  // A new lesson replaces this screen; the one just seen is already finished.
  const openMoreCards = useCallback(() => {
    summaryExitRef.current = 'more';
    lessonStart.start((r, params) => navigation.replace(r, params), { afterFinish: true });
  }, [lessonStart, navigation]);

  const handleNext = useCallback(() => {
    if (currentIndex < words.length - 1) {
      setCurrentIndex(prev => prev + 1);
      if (lessonRef.current) dispatch({ type: 'LESSON_CARD', id: lessonRef.current.id, index: currentIndex + 1 });
    } else {
      finishLesson(currentIndex);
    }
  }, [currentIndex, words.length, finishLesson, dispatch]);

  // No ad between the flashcards and the quiz: the interstitial comes after
  // Results (ResultsScreen), at a natural break.
  // "Teste geç" (header) — the same path as the end of the deck.
  const handleFinish = useCallback(() => {
    // No card drawn yet: nothing was met, so there is nothing to quiz (and the
    // latch must not be taken, or the deck would stay dead).
    if (cardAreaH === 0 || !decisionLatch.claim()) return;
    finishLesson(currentIndex);
  }, [currentIndex, cardAreaH, finishLesson, decisionLatch]);

  const handleSwipeRight = useCallback(() => {
    setShowSwipeHint(false);
    selfRatingsRef.current[words[currentIndex].id] = 'dont_know';
    handleNext();
  }, [currentIndex, words, handleNext]);

  const handleSwipeLeft = useCallback(() => {
    setShowSwipeHint(false);
    selfRatingsRef.current[words[currentIndex].id] = 'know';
    if (!state.hasSeenKnowHint) {
      // Card already flew off — modal will call handleNext when user confirms
      knowHintFromSwipeRef.current = true;
      setShowKnowHintModal(true);
      return;
    }
    handleNext();
  }, [currentIndex, words, handleNext, state.hasSeenKnowHint]);

  const dismissSwipeHint = useCallback(() => {
    if (!showSwipeHint) return;
    setShowSwipeHint(false);
    dispatch({ type: 'MARK_SWIPE_HINT_SEEN' });
  }, [showSwipeHint, dispatch]);

  const handleKnow = () => {
    if (decisionLatch.held) return;
    dismissSwipeHint();
    if (!state.hasSeenKnowHint) {
      // The modal decides (and claims the card) when the user answers it.
      knowHintFromSwipeRef.current = false;
      setShowKnowHintModal(true);
      return;
    }
    decisionLatch.claim();
    haptic('success');
    setSwipeCommand('left');
  };

  const handleDontKnow = () => {
    if (!decisionLatch.claim()) return;
    dismissSwipeHint();
    haptic('light');
    setSwipeCommand('right');
  };

  // "İptal" and the Android back button take the same path: after a swipe the
  // card has already flown off (and holds the latch), so the deck must advance.
  const cancelKnowHint = () => {
    setShowKnowHintModal(false);
    if (knowHintFromSwipeRef.current) {
      knowHintFromSwipeRef.current = false;
      handleNext();
    }
  };

  const handleSwipeCommandDone = () => {
    setSwipeCommand(null);
  };

  if (summary) {
    // "More cards" only after a lesson deck; a practice or redo deck (custom
    // words, wrong words) has no next deck of its own.
    const canContinue = !transientKind && lessonStart.nextWords().length > 0;
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SafeAreaView style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.summaryScroll}>
            <Ionicons
              name="checkmark-circle"
              size={56}
              color={theme.correct}
              style={{ alignSelf: 'center' }}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text accessibilityRole="header" maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.summaryTitle, { color: theme.text }]}>
              {t('summary.title')}
            </Text>
            <View
              style={[styles.summaryStats, !statsInRow && styles.summaryStatsStacked, { opacity: statsVisible ? 1 : 0 }]}
              onLayout={e => setStatsWidth(e.nativeEvent.layout.width)}
            >
              <View
                style={[styles.summaryStat, statsInRow && styles.summaryStatInRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`${t('summary.studied')}: ${summary.studied}`}
              >
                <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.summaryValue, { color: theme.text }]}>{summary.studied}</Text>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>{t('summary.studied')}</Text>
              </View>
              <View
                style={[styles.summaryStat, statsInRow && styles.summaryStatInRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`${t('summary.known')}: ${summary.known}`}
              >
                <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.summaryValue, { color: theme.text }]}>{summary.known}</Text>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>{t('summary.known')}</Text>
              </View>
            </View>
            <Text style={[styles.summaryNote, { color: theme.textSecondary }]}>{t('summary.note')}</Text>

            <View style={styles.summaryActions}>
              {canContinue ? (
                <TouchableOpacity
                  onPress={openMoreCards}
                  accessibilityRole="button"
                  style={[styles.modalBtnPrimary, { backgroundColor: theme.primaryFill }]}
                >
                  <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>{t('summary.more')}</Text>
                </TouchableOpacity>
              ) : !transientKind ? (
                <Text style={[styles.summaryNote, { color: theme.textSecondary }]}>{t('summary.noMore')}</Text>
              ) : null}
              <TouchableOpacity
                onPress={openSummaryQuiz}
                accessibilityRole="button"
                style={[styles.summaryOutline, { borderColor: theme.primary }]}
              >
                <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.modalBtnPrimaryText, { color: theme.primary }]}>{t('summary.quiz')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.popTo('Main')}
                accessibilityRole="button"
                style={styles.modalBtnSecondary}
              >
                <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>{t('summary.home')}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
          {statWidths.measurer}
        </SafeAreaView>
      </View>
    );
  }

  if (words.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }]}>
        <Ionicons name="checkmark-circle" size={40} color={theme.correct} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text
          accessibilityRole="header"
          style={{ color: theme.text, fontSize: 18, textAlign: 'center', padding: spacing.lg }}
        >
          {t('flashcard.allDone')}
        </Text>
        <TouchableOpacity
          onPress={() => navigation.popTo('Main')}
          accessibilityRole="button"
          style={{ marginTop: spacing.sm, minHeight: minTouch, justifyContent: 'center', paddingHorizontal: spacing.md }}
        >
          <Text style={{ color: theme.primary, fontSize: 16, fontWeight: '600' }}>{t('flashcard.allDoneHome')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => setShowExitModal(true)}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.exit')}
          >
            <Ionicons name="close" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <ProgressBar
              value={currentIndex + 1}
              max={words.length}
              theme={theme}
              accessibilityLabel={t('flashcard.progressLabel')}
              valueText={t('flashcard.progressValue', { n: currentIndex + 1, total: words.length })}
            />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.progressCount, { color: theme.textSecondary }]}>
              {t('flashcard.progressValue', { n: currentIndex + 1, total: words.length })}
            </Text>
          </View>
          <TouchableOpacity
            onPress={handleFinish}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.finish')}
            // The summary counts only the cards met so far (FINISH_CARDS).
            accessibilityHint={t('flashcard.finishHint')}
          >
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} numberOfLines={1} style={[styles.skipText, { color: theme.primary }]}>{t('flashcard.finish')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.cardArea} onLayout={e => setCardAreaH(e.nativeEvent.layout.height)}>
          {cardAreaH > 0 && [2, 1].map(offset => {
            const idx = currentIndex + offset;
            if (idx >= words.length) return null;
            return (
              <View
                key={idx}
                style={[
                  styles.cardWrapper,
                  { height: cardHeight, transform: [{ scale: 1 - offset * 0.04 }, { translateY: offset * 12 }], zIndex: -offset },
                ]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                {/* Neutral, not the brand face: behind a flipped (white) card a
                    purple edge read as a rendering seam. */}
                <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[styles.wordText, { color: theme.text, marginBottom: 0 }]} numberOfLines={1}>
                    {words[idx].word}
                  </Text>
                </View>
              </View>
            );
          })}

          {cardAreaH > 0 && currentIndex < words.length && (
            <FlashCard
              key={currentIndex}
              word={words[currentIndex]}
              theme={theme}
              isTop={true}
              cardHeight={cardHeight}
              onSwipeLeft={handleSwipeLeft}
              onSwipeRight={handleSwipeRight}
              onKnow={handleKnow}
              onLearn={handleDontKnow}
              decisionLatch={decisionLatch}
              swipeCommand={swipeCommand}
              onSwipeCommandDone={handleSwipeCommandDone}
              reduceMotion={reduceMotion}
            />
          )}

        </View>

        {/* Swipe hint row — in-flow, between card area and action buttons */}
        <View
          style={[styles.hintSlot, hintSlotH > 0 && { minHeight: hintSlotH }]}
          onLayout={e => { if (showSwipeHint && hintSlotH === 0) setHintSlotH(e.nativeEvent.layout.height); }}
        >
          {showSwipeHint && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.swipeHintRow,
                { opacity: swipeHintAnim, backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={styles.swipeHintCol}>
                <Image
                  source={require('../../assets/swipe-left.png')}
                  style={styles.swipeHintIcon}
                  resizeMode="contain"
                  accessible={false}
                />
                <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.swipeHintLabel, { color: theme.correct }]}>{t('flashcard.swipeLeft')}</Text>
              </View>
              <View style={[styles.swipeHintDivider, { backgroundColor: theme.border }]} />
              <View style={styles.swipeHintCol}>
                <Image
                  source={require('../../assets/swipe-right.png')}
                  style={styles.swipeHintIcon}
                  resizeMode="contain"
                  accessible={false}
                />
                <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.swipeHintLabel, { color: theme.primary }]}>{t('flashcard.swipeRight')}</Text>
              </View>
            </Animated.View>
          )}

          <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.swipeHelperText, { color: theme.textSecondary }]}>{t('flashcard.swipeHelper')}</Text>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={handleKnow}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.know')}
            accessibilityHint={t('flashcard.knowHint')}
            style={[styles.actionBtn, { backgroundColor: theme.correctLight, borderColor: theme.correct }]}
          >
            <Ionicons name="checkmark" size={20} color={theme.correct} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.actionBtnText, { color: theme.correct }]}>{t('flashcard.know')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleDontKnow}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('flashcard.learn')}
            accessibilityHint={t('flashcard.learnHint')}
            style={[styles.actionBtn, { backgroundColor: theme.primaryLight, borderColor: theme.primary }]}
          >
            <Ionicons name="book-outline" size={20} color={theme.primary} />
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.actionBtnText, { color: theme.primary }]}>{t('flashcard.learn')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* ── Exit confirmation modal ──────────────────────────────────────────── */}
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
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>{t('flashcard.exitContinue')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setShowExitModal(false);
                      navigation.popTo('Main');
                    }}
                    accessibilityRole="button"
                    style={styles.modalBtnSecondary}
                  >
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>{t('common.exitAnyway')}</Text>
                  </TouchableOpacity>
                </>
              }
            >
              <Text accessibilityRole="header" maxFontSizeMultiplier={DIALOG_MAX_SCALE.title} style={[styles.modalTitle, { color: theme.text }]}>{t('flashcard.exitTitle')}</Text>
              <Text maxFontSizeMultiplier={DIALOG_MAX_SCALE.body} style={[styles.modalMessage, { color: theme.textSecondary }]}>
                {tn('flashcard.exitLeft', words.length - currentIndex)}
                {lessonRef.current ? ` ${t('flashcard.exitResume')}` : ''}
              </Text>
            </ModalScroll>
          </View>
        </View>
      </Modal>

      {/* ── First-time "Biliyorum" hint modal ───────────────────────────────── */}
      <Modal
        visible={showKnowHintModal}
        transparent
        animationType="fade"
        onRequestClose={cancelKnowHint}
      >
        <View style={styles.modalOverlay} accessibilityViewIsModal>
          <View style={[styles.modalCard, { backgroundColor: theme.card }, elevation(theme, 'lg')]}>
            <ModalScroll
              footer={
                <>
                  <TouchableOpacity
                    onPress={() => {
                      setShowKnowHintModal(false);
                      markKnowHintSeen();
                      haptic('success');
                      if (knowHintFromSwipeRef.current) {
                        knowHintFromSwipeRef.current = false;
                        handleNext(); // card already flew off; just advance
                      } else if (decisionLatch.claim()) {
                        setSwipeCommand('left');
                      }
                    }}
                    accessibilityRole="button"
                    style={[styles.modalBtnPrimary, { backgroundColor: toneColors(theme, 'success').bg, borderColor: theme.correct, borderWidth: 1.5 }]}
                  >
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.modalBtnPrimaryText, { color: toneColors(theme, 'success').fg }]}>{t('flashcard.knowYes')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setShowKnowHintModal(false);
                      markKnowHintSeen();
                      haptic('warning');
                      if (knowHintFromSwipeRef.current) {
                        knowHintFromSwipeRef.current = false;
                        selfRatingsRef.current[words[currentIndex].id] = 'dont_know';
                        handleNext();
                      } else if (decisionLatch.claim()) {
                        setSwipeCommand('right');
                      }
                    }}
                    accessibilityRole="button"
                    style={[styles.modalBtnPrimary, { backgroundColor: theme.primaryFill, marginTop: spacing.sm }]}
                  >
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>{t('flashcard.knowStart')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={cancelKnowHint}
                    accessibilityRole="button"
                    style={styles.modalBtnSecondary}
                  >
                    <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>{t('common.cancel')}</Text>
                  </TouchableOpacity>
                </>
              }
            >
              <Text accessibilityRole="header" maxFontSizeMultiplier={DIALOG_MAX_SCALE.title} style={[styles.modalTitle, { color: theme.text }]}>{t('flashcard.knowTitle')}</Text>
              <Text maxFontSizeMultiplier={DIALOG_MAX_SCALE.body} style={[styles.modalMessage, { color: theme.textSecondary }]}>
                {t('flashcard.knowBody1')}{'\n\n'}
                {t('flashcard.knowBody2')}
              </Text>
            </ModalScroll>
          </View>
        </View>
      </Modal>
    </View>
  );
};

// The card's height comes from the measured card area (see cardHeight).
// Below it sit the two cards peeking out of the deck (12 + 12 pt).
const CARD_STACK_ROOM = 24 + spacing.md;
const MAX_CARD_HEIGHT = height * 0.56;
const MIN_CARD_HEIGHT = Math.min(260, height * 0.36);

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  backBtn: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  skipBtn: { minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs, marginRight: -spacing.xs },
  progressCount: { fontSize: 12, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  skipText: { fontWeight: '600', fontSize: 14 },
  cardArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  cardWrapper: {
    position: 'absolute',
    width: CARD_WIDTH,
    borderRadius: CARD_RADIUS,
  },
  card: {
    flex: 1,
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    overflow: 'hidden',
  },
  cardBack: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    borderWidth: 1.5,
    paddingTop: spacing.md, // the flip hint is in the flow here, at the front's height
  },
  cardFront: {
    borderWidth: 0,
    backgroundColor: brand.gradient[0],
  },
  frontWord: {
    color: brand.onBrand,
    fontSize: 40,
    lineHeight: 48,
  },
  frontChips: {
    position: 'absolute',
    bottom: spacing.lg,
    left: spacing.lg,
    right: spacing.lg,
  },
  backScroll: {
    alignSelf: 'stretch',
  },
  backScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  backScrollInner: {
    alignItems: 'center',
  },
  backWordRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  backWord: {
    ...typography.h4,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
  },
  tapHintRow: {
    position: 'absolute',
    top: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tapHintRowBack: {
    position: 'relative',
    top: 0,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  backChip: { borderWidth: 1 },
  tapHint: {
    fontSize: 12,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 0.3,
  },
  wordText: {
    ...typography.word,
    textAlign: 'center',
    marginBottom: spacing.md,
    fontFamily: 'Inter_800ExtraBold',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  chipText: { fontSize: 12, fontWeight: '700', fontFamily: 'Inter_700Bold' },
  meaningText: {
    ...typography.word,
    fontSize: 32,
    lineHeight: 38,
    textAlign: 'center',
    marginBottom: spacing.md,
    fontFamily: 'Inter_800ExtraBold',
  },
  sentenceBg: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    maxWidth: '100%',
  },
  sentenceText: {
    fontSize: 15,
    fontStyle: 'italic',
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    lineHeight: 22,
  },
  sentenceTarget: {
    fontFamily: 'Inter_800ExtraBold',
    fontWeight: '800',
  },
  exampleTrText: {
    fontSize: 13,
    fontStyle: 'italic',
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  speakHitArea: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    minWidth: minTouch,
    minHeight: minTouch,
  },
  speakRing: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  speakBtn: {
    width: minTouch,
    height: minTouch,
    borderRadius: minTouch / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeLabel: {
    position: 'absolute',
    top: 20,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1.5,
  },
  swipeLabelLeft: { left: 16 },
  swipeLabelRight: { right: 16 },
  swipeLabelText: { fontWeight: '700', fontSize: 13, fontFamily: 'Inter_700Bold' },
  swipeHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
  },
  swipeHintCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  swipeHintDivider: {
    width: StyleSheet.hairlineWidth,
    height: 36,
    marginHorizontal: spacing.sm,
  },
  swipeHintIcon: {
    width: 34,
    height: 34,
  },
  swipeHintLabel: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  hintSlot: { justifyContent: 'flex-end' },
  swipeHelperText: {
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    gap: spacing.xs,
  },
  actionBtnText: { fontSize: 16, fontWeight: '700', fontFamily: 'Inter_700Bold', flexShrink: 1 },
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
    fontSize: 22,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  modalMessage: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  modalBtnPrimary: {
    borderRadius: radius.lg,
    minHeight: minTouch,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnPrimaryText: {
    fontSize: 15,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  modalBtnSecondary: {
    minHeight: minTouch,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnSecondaryText: {
    fontSize: 14,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },

  /* End-of-deck summary (WordSwipe Global) */
  summaryScroll: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  summaryTitle: { ...typography.h2, textAlign: 'center' },
  summaryStats: { flexDirection: 'row', gap: spacing.sm },
  summaryStatsStacked: { flexDirection: 'column' },
  summaryStat: { alignItems: 'center', padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, gap: 2 },
  summaryStatInRow: { flex: 1 },
  summaryValue: { ...typography.h2, fontVariant: ['tabular-nums'] },
  summaryLabel: { ...typography.caption, textAlign: 'center' },
  summaryNote: { ...typography.caption, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  summaryActions: { gap: spacing.sm, marginTop: spacing.sm },
  summaryOutline: {
    borderRadius: radius.lg,
    borderWidth: 1.5,
    minHeight: minTouch,
    paddingVertical: spacing.md - 2,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
