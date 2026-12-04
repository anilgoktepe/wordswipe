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
} from 'react-native';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useApp } from '../context/AppContext';
import { useInterstitialAd } from '../hooks/useInterstitialAd';
import { Word, PartOfSpeech } from '../data/vocabulary';
import { getTheme, toneColors, spacing, radius, typography, shadows, minTouch } from '../utils/theme';
import { Button } from '../components/Button';
import { ProgressBar } from '../components/ProgressBar';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { prefetchEnrichments } from '../services/wordEnrichment';
import { SoundService } from '../utils/sound';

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
const CARD_RADIUS = radius.lg;

const POS_LABEL: Record<PartOfSpeech, string | null> = {
  noun: 'isim',
  verb: 'fiil',
  adjective: 'sıfat',
  adverb: 'zarf',
  phrase: 'ifade',
  other: null,
};

const LEVEL_LABEL = { easy: 'Kolay', medium: 'Orta', hard: 'Zor' } as const;

// ─── SpeakButton ─────────────────────────────────────────────────────────────

const SpeakButton: React.FC<{ word: string; theme: ReturnType<typeof getTheme>; reduceMotion: boolean }> = ({ word, theme, reduceMotion }) => {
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

    // Press-down scale
    Animated.sequence([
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
      accessibilityLabel="Telaffuzu dinle"
      accessibilityState={{ selected: speaking }}
      style={styles.speakHitArea}
    >
      {/* Outer pulse ring — only visible while speaking */}
      <Animated.View
        style={[
          styles.speakRing,
          {
            backgroundColor: speaking ? theme.primaryLight : 'transparent',
            transform: [{ scale: speaking ? pulseAnim : 1 }],
          },
        ]}
      />
      {/* Icon button */}
      <Animated.View
        style={[
          styles.speakBtn,
          {
            backgroundColor: speaking ? theme.primaryFill : theme.surfaceSecondary,
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <Ionicons
          name={speaking ? 'volume-high' : 'volume-medium-outline'}
          size={20}
          color={speaking ? theme.onPrimary : theme.textSecondary}
        />
      </Animated.View>
    </Pressable>
  );
};

interface Props {
  navigation: any;
}

const FlashCard: React.FC<{
  word: Word;
  theme: ReturnType<typeof getTheme>;
  isTop: boolean;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  swipeCommand: 'left' | 'right' | null;
  onSwipeCommandDone: () => void;
  reduceMotion: boolean;
}> = ({ word, theme, isTop, onSwipeLeft, onSwipeRight, swipeCommand, onSwipeCommandDone, reduceMotion }) => {
  const [flipped, setFlipped] = useState(false);
  const flipAnim = useRef(new Animated.Value(0)).current;
  const pan = useRef(new Animated.ValueXY()).current;

  useEffect(() => {
    if (!swipeCommand || !isTop) return;
    const toX = swipeCommand === 'left' ? -width * 1.5 : width * 1.5;
    Animated.timing(pan, {
      toValue: { x: toX, y: 0 },
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      onSwipeCommandDone();
      if (swipeCommand === 'left') onSwipeLeft();
      else onSwipeRight();
    });
  }, [swipeCommand, isTop, pan, onSwipeCommandDone, onSwipeLeft, onSwipeRight]);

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

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => isTop,
      onMoveShouldSetPanResponder: (_, gs) => isTop && Math.abs(gs.dx) > 5,
      onPanResponderMove: (_, gs) => {
        pan.setValue({ x: gs.dx, y: gs.dy * 0.2 });
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dx > SWIPE_THRESHOLD) {
          Speech.stop();
          haptic('light');
          Animated.timing(pan, {
            toValue: { x: width * 1.5, y: gs.dy },
            duration: 280,
            useNativeDriver: true,
          }).start(onSwipeRight);
        } else if (gs.dx < -SWIPE_THRESHOLD) {
          Speech.stop();
          haptic('success');
          SoundService.playCorrect();
          Animated.timing(pan, {
            toValue: { x: -width * 1.5, y: gs.dy },
            duration: 280,
            useNativeDriver: true,
          }).start(onSwipeLeft);
        } else {
          Animated.spring(pan, {
            toValue: { x: 0, y: 0 },
            useNativeDriver: true,
            tension: 100,
            friction: 8,
          }).start();
        }
      },
    })
  ).current;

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
    inputRange: [-SWIPE_THRESHOLD, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const rightIndicatorOpacity = pan.x.interpolate({
    inputRange: [0, SWIPE_THRESHOLD],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const success = toneColors(theme, 'success');
  const brand = toneColors(theme, 'primary');
  const posLabel = word.partOfSpeech ? POS_LABEL[word.partOfSpeech] : null;
  const cardFace = { backgroundColor: theme.surface, borderColor: theme.border };

  return (
    <Animated.View
      {...(isTop ? panResponder.panHandlers : {})}
      style={[
        styles.cardWrapper,
        { backgroundColor: theme.surface },
        isTop && {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            { rotate },
          ],
        },
      ]}
    >
      {isTop && (
        <>
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swipeLabel,
              styles.swipeLabelLeft,
              { backgroundColor: success.bg, borderColor: success.fg, opacity: leftIndicatorOpacity },
            ]}
          >
            <Ionicons name="checkmark" size={14} color={success.fg} />
            <Text style={[styles.swipeLabelText, { color: success.fg }]}>Biliyorum</Text>
          </Animated.View>
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swipeLabel,
              styles.swipeLabelRight,
              { backgroundColor: brand.bg, borderColor: brand.fg, opacity: rightIndicatorOpacity },
            ]}
          >
            <Ionicons name="book-outline" size={14} color={brand.fg} />
            <Text style={[styles.swipeLabelText, { color: brand.fg }]}>Öğren</Text>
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
            cardFace,
            {
              opacity: frontOpacity,
              transform: [{ rotateY: frontRotate }],
              backfaceVisibility: 'hidden',
            },
          ]}
        >
          <Pressable
            onPress={flipCard}
            accessibilityRole="button"
            accessibilityLabel="Kartı çevir"
            accessibilityHint="Kelimenin Türkçe anlamını ve örnek cümleyi gösterir"
            hitSlop={{ top: 14, bottom: 14, left: 24, right: 24 }}
            style={styles.tapHintRow}
          >
            <Ionicons name="sync-outline" size={14} color={theme.textSecondary} />
            <Text style={[styles.tapHint, { color: theme.textSecondary }]}>Çevirmek için dokun</Text>
          </Pressable>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.3}
            style={[styles.wordText, { color: theme.text }]}
          >
            {word.word}
          </Text>
          <SpeakButton word={word.word} theme={theme} reduceMotion={reduceMotion} />
          <View style={styles.chipRow}>
            {posLabel ? (
              <View style={[styles.chip, { backgroundColor: theme.surfaceSecondary }]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, { color: theme.textSecondary }]}>{posLabel}</Text>
              </View>
            ) : null}
            <View style={[styles.chip, { backgroundColor: theme.surfaceSecondary }]}>
              <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, { color: theme.textSecondary }]}>
                {LEVEL_LABEL[word.level]}
              </Text>
            </View>
          </View>
        </Animated.View>

        <Animated.View
          pointerEvents={flipped ? 'auto' : 'none'}
          accessibilityElementsHidden={!flipped}
          importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
          style={[
            styles.card,
            styles.cardBack,
            cardFace,
            {
              opacity: backOpacity,
              transform: [{ rotateY: backRotate }],
              backfaceVisibility: 'hidden',
            },
          ]}
        >
          <Pressable
            onPress={flipCard}
            accessibilityRole="button"
            accessibilityLabel="Kartı geri çevir"
            hitSlop={{ top: 14, bottom: 14, left: 24, right: 24 }}
            style={styles.tapHintRow}
          >
            <Ionicons name="sync-outline" size={14} color={theme.textSecondary} />
            <Text style={[styles.tapHint, { color: theme.textSecondary }]}>Geri dönmek için dokun</Text>
          </Pressable>
          <Text maxFontSizeMultiplier={1.3} style={[styles.meaningText, { color: theme.text }]}>{word.translation}</Text>
          <View style={[styles.sentenceBg, { backgroundColor: theme.surfaceSecondary }]}>
            <Text maxFontSizeMultiplier={1.3} style={[styles.sentenceText, { color: theme.text }]}>"{word.example}"</Text>
            {word.exampleTr ? (
              <Text maxFontSizeMultiplier={1.3} style={[styles.exampleTrText, { color: theme.textSecondary }]}>"{word.exampleTr}"</Text>
            ) : null}
          </View>
        </Animated.View>
      </TouchableOpacity>
    </Animated.View>
  );
};

export const FlashcardScreen: React.FC<Props> = ({ navigation }) => {
  const { state, dispatch, getDailyWords } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [swipeCommand, setSwipeCommand] = useState<'left' | 'right' | null>(null);
  const [showExitModal, setShowExitModal] = useState(false);
  const [showKnowHintModal, setShowKnowHintModal] = useState(false);
  const [showSwipeHint, setShowSwipeHint] = useState(!state.hasSeenSwipeHint);
  const swipeHintAnim = useRef(new Animated.Value(0)).current;
  const knowHintFromSwipeRef = useRef(false);
  const { showInterstitial } = useInterstitialAd();

  const words = state.sessionWords.length > 0 ? state.sessionWords : getDailyWords();

  // Tracks the self-rating the user gave each word during the flashcard phase.
  // Passed to QuizScreen so the SRS policy can account for (un)confidence.
  const selfRatingsRef = useRef<Record<number, 'know' | 'dont_know'>>({});

  useEffect(() => {
    if (words.length > 0) {
      prefetchEnrichments(words.map(w => w.word));
    }
  }, [words.length, words]);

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

  const finishLesson = useCallback((seenUpToIndex: number) => {
    const seenWords = words.slice(0, seenUpToIndex + 1);
    dispatch({ type: 'SET_LAST_LESSON_WORDS', wordIds: seenWords.map(w => w.id) });
    // XP and streak are awarded in QuizScreen after validated learning — not here.
    navigation.navigate('Quiz', { selfRatings: selfRatingsRef.current, source: 'lesson' });
  }, [words, dispatch, navigation]);

  const handleNext = useCallback(() => {
    if (currentIndex < words.length - 1) {
      setCurrentIndex(prev => prev + 1);
    } else {
      finishLesson(currentIndex);
    }
  }, [currentIndex, words.length, finishLesson]);

  const handleFinish = useCallback(async () => {
    await showInterstitial();
    finishLesson(currentIndex);
  }, [currentIndex, finishLesson, showInterstitial]);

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
    if (swipeCommand) return;
    dismissSwipeHint();
    if (!state.hasSeenKnowHint) {
      knowHintFromSwipeRef.current = false;
      setShowKnowHintModal(true);
      return;
    }
    haptic('success');
    setSwipeCommand('left');
  };

  const handleDontKnow = () => {
    if (swipeCommand) return;
    dismissSwipeHint();
    haptic('light');
    setSwipeCommand('right');
  };

  const handleSwipeCommandDone = () => {
    setSwipeCommand(null);
  };

  if (words.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background, justifyContent: 'center', alignItems: 'center' }]}>
        <Ionicons name="checkmark-circle" size={40} color={theme.correct} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text
          accessibilityRole="header"
          style={{ color: theme.text, fontSize: 18, textAlign: 'center', padding: spacing.lg }}
        >
          Bugün tüm kelimeleri tamamladın!
        </Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('Main')}
          accessibilityRole="button"
          style={{ marginTop: spacing.sm, minHeight: minTouch, justifyContent: 'center', paddingHorizontal: spacing.md }}
        >
          <Text style={{ color: theme.primary, fontSize: 16, fontWeight: '600' }}>Ana Sayfaya Dön</Text>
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
            accessibilityLabel="Dersten çık"
          >
            <Ionicons name="close" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: spacing.md }}>
            <ProgressBar
              value={currentIndex + 1}
              max={words.length}
              theme={theme}
              accessibilityLabel="Kart ilerlemesi"
              valueText={`Kart ${currentIndex + 1} / ${words.length}`}
            />
            <Text style={[styles.progressCount, { color: theme.textSecondary }]}>
              Kart {currentIndex + 1} / {words.length}
            </Text>
          </View>
          <TouchableOpacity
            onPress={handleFinish}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel="Atla"
            accessibilityHint="Şimdiye kadar gördüğün kelimelerle teste geçer"
          >
            <Text style={[styles.skipText, { color: theme.primary }]}>Atla</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.cardArea}>
          {[2, 1].map(offset => {
            const idx = currentIndex + offset;
            if (idx >= words.length) return null;
            return (
              <View
                key={idx}
                style={[
                  styles.cardWrapper,
                  { transform: [{ scale: 1 - offset * 0.04 }, { translateY: offset * 12 }], zIndex: -offset },
                ]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[styles.wordText, { color: theme.text, marginBottom: 0 }]} numberOfLines={1}>
                    {words[idx].word}
                  </Text>
                </View>
              </View>
            );
          })}

          {currentIndex < words.length && (
            <FlashCard
              key={currentIndex}
              word={words[currentIndex]}
              theme={theme}
              isTop={true}
              onSwipeLeft={handleSwipeLeft}
              onSwipeRight={handleSwipeRight}
              swipeCommand={swipeCommand}
              onSwipeCommandDone={handleSwipeCommandDone}
              reduceMotion={reduceMotion}
            />
          )}

        </View>

        {/* Swipe hint row — in-flow, between card area and action buttons */}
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
              <Text style={[styles.swipeHintLabel, { color: theme.correct }]}>Sola: Biliyorum</Text>
            </View>
            <View style={[styles.swipeHintDivider, { backgroundColor: theme.border }]} />
            <View style={styles.swipeHintCol}>
              <Image
                source={require('../../assets/swipe-right.png')}
                style={styles.swipeHintIcon}
                resizeMode="contain"
                accessible={false}
              />
              <Text style={[styles.swipeHintLabel, { color: theme.primary }]}>Sağa: Öğren</Text>
            </View>
          </Animated.View>
        )}

        <Text style={[styles.swipeHelperText, { color: theme.textSecondary }]}>Kaydır veya butonları kullan</Text>

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={handleKnow}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Biliyorum"
            accessibilityHint="Bu kelimeyi bildiğini işaretler; testlerde ve tekrarlarda daha az karşına çıkar"
            style={[styles.actionBtn, { backgroundColor: theme.correctLight, borderColor: theme.correct }]}
          >
            <Ionicons name="checkmark" size={20} color={theme.correct} />
            <Text style={[styles.actionBtnText, { color: theme.correct }]}>Biliyorum</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleDontKnow}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Öğren"
            accessibilityHint="Bu kelimeyi öğrenilecek olarak işaretler"
            style={[styles.actionBtn, { backgroundColor: theme.primaryLight, borderColor: theme.primary }]}
          >
            <Ionicons name="book-outline" size={20} color={theme.primary} />
            <Text style={[styles.actionBtnText, { color: theme.primary }]}>Öğren</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Button
            title="Bitir ve Teste Geç"
            onPress={handleFinish}
            size="lg"
            theme={theme}
            icon={<Ionicons name="chevron-forward" size={18} color={theme.onPrimary} />}
            accessibilityHint="Şimdiye kadar gördüğün kelimelerle teste geçer"
          />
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
          <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
            <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>Dersten çıkılsın mı?</Text>
            <Text style={[styles.modalMessage, { color: theme.textSecondary }]}>
              Bu derste {words.length - currentIndex} kelime kaldı.
            </Text>
            <TouchableOpacity
              onPress={() => setShowExitModal(false)}
              accessibilityRole="button"
              style={[styles.modalBtnPrimary, { backgroundColor: theme.primaryFill }]}
            >
              <Text style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>Öğrenmeye Devam</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setShowExitModal(false);
                navigation.navigate('Main');
              }}
              accessibilityRole="button"
              style={styles.modalBtnSecondary}
            >
              <Text style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>Yine de çık</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── First-time "Biliyorum" hint modal ───────────────────────────────── */}
      <Modal
        visible={showKnowHintModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowKnowHintModal(false)}
      >
        <View style={styles.modalOverlay} accessibilityViewIsModal>
          <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
            <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>Biliyor musun?</Text>
            <Text style={[styles.modalMessage, { color: theme.textSecondary }]}>
              Bu kelimeyi bildiğin için, testlerde ve tekrarlarda daha az karşına çıkaracağız.{'\n\n'}
              Pratik yapmak istiyorsan sağdaki "Öğren" butonunu kullanabilirsin.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setShowKnowHintModal(false);
                markKnowHintSeen();
                haptic('success');
                if (knowHintFromSwipeRef.current) {
                  knowHintFromSwipeRef.current = false;
                  handleNext(); // card already flew off; just advance
                } else {
                  setSwipeCommand('left');
                }
              }}
              accessibilityRole="button"
              style={[styles.modalBtnPrimary, { backgroundColor: toneColors(theme, 'success').bg, borderColor: theme.correct, borderWidth: 1.5 }]}
            >
              <Text style={[styles.modalBtnPrimaryText, { color: toneColors(theme, 'success').fg }]}>Evet, bu kelimeyi iyi biliyorum</Text>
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
                } else {
                  setSwipeCommand('right');
                }
              }}
              accessibilityRole="button"
              style={[styles.modalBtnPrimary, { backgroundColor: theme.primaryFill, marginTop: spacing.sm }]}
            >
              <Text style={[styles.modalBtnPrimaryText, { color: theme.onPrimary }]}>Öğrenmeye başla</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setShowKnowHintModal(false);
                if (knowHintFromSwipeRef.current) {
                  // Card already gone — must advance regardless
                  knowHintFromSwipeRef.current = false;
                  handleNext();
                }
              }}
              accessibilityRole="button"
              style={styles.modalBtnSecondary}
            >
              <Text style={[styles.modalBtnSecondaryText, { color: theme.textSecondary }]}>İptal</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const CARD_HEIGHT = height * 0.44;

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
  skipBtn: { minWidth: minTouch, minHeight: minTouch, alignItems: 'center', justifyContent: 'center' },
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
    height: CARD_HEIGHT,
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
  },
  tapHintRow: {
    position: 'absolute',
    top: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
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
    paddingBottom: spacing.sm,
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
  actionBtnText: { fontSize: 16, fontWeight: '700', fontFamily: 'Inter_700Bold' },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.xs,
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
    ...shadows.lg,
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
});
