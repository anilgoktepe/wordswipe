/**
 * XPPopup — imperative floating "+N puan" reward badge.
 *
 * xpPopupRef.current?.show(amount, anchor?) triggers it; hide() clears it.
 * With an anchor (utils/quizFeedback xpPopupAnchor) the badge rises from that
 * frame's right end, in the parent's own coordinates — render it inside the
 * same container as the frame.  Without one it keeps its legacy place, 42%
 * down its parent, centred.
 *
 * The badge is never an accessibility element: the caller announces the
 * result once (QuizScreen), so VoiceOver neither reads it twice nor finds an
 * invisible "+N puan" after it faded.  Runs on the native thread.
 */
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Animated, Text, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { elevation, motion, radius, spacing } from '../utils/theme';
import { XP_POPUP_TIMING, type XPPopupAnchor } from '../utils/quizFeedback';

export interface XPPopupHandle {
  show: (amount: number, anchor?: XPPopupAnchor | null) => void;
  hide: () => void;
}

/** How far the badge rises from its anchor (design proposal §4.3). */
const RISE = 24;

export const XPPopup = forwardRef<XPPopupHandle, { theme?: { castsShadow?: boolean } }>(({ theme }, ref) => {
  const opacity    = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scale      = useRef(new Animated.Value(0.6)).current;
  const [view, setView] = useState<{ amount: number; anchor: XPPopupAnchor | null }>({ amount: 1, anchor: null });
  // The badge's own height (it follows Dynamic Type), so it can be centred on
  // the anchor line.  The first value is the default-size height.
  const [pillHeight, setPillHeight] = useState(34);
  const reduceMotion = useReduceMotion();

  const stop = () => {
    opacity.stopAnimation();
    translateY.stopAnimation();
    scale.stopAnimation();
  };

  // An animation must not outlive the screen that started it.
  useEffect(() => stop, []);

  useImperativeHandle(ref, () => ({
    show(xp: number, anchor?: XPPopupAnchor | null) {
      setView({ amount: xp, anchor: anchor ?? null });
      stop();
      opacity.setValue(0);
      const { in: fadeIn, hold, out } = XP_POPUP_TIMING;
      const fade = Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: fadeIn, useNativeDriver: true }),
        Animated.delay(hold),
        Animated.timing(opacity, { toValue: 0, duration: out, useNativeDriver: true }),
      ]);

      if (reduceMotion) {
        // No pop or rise: appear where the rise would end, hold, fade.
        scale.setValue(1);
        translateY.setValue(-RISE);
        fade.start();
        return;
      }

      scale.setValue(0.6);
      translateY.setValue(0);
      Animated.parallel([
        fade,
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, ...motion.press }),
        Animated.timing(translateY, {
          toValue: -RISE,
          duration: fadeIn + hold + out,
          easing: t => 1 - Math.pow(1 - t, 3),
          useNativeDriver: true,
        }),
      ]).start();
    },
    hide() {
      stop();
      opacity.setValue(0);
    },
  }));

  const { amount, anchor } = view;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        anchor
          ? [styles.anchored, { left: anchor.left, top: anchor.top - pillHeight / 2, width: anchor.width }]
          : styles.legacy,
        { opacity, transform: [{ translateY }, { scale }] },
      ]}
    >
      <View
        style={[styles.pill, elevation(theme ?? {}, 'md')]}
        onLayout={e => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && h !== pillHeight) setPillHeight(h);
        }}
      >
        <Text maxFontSizeMultiplier={1.5} style={styles.text}>+{amount} puan</Text>
        <Ionicons name="star" size={16} color="#FDE68A" />
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  legacy: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    zIndex: 9999,
    alignItems: 'center',
  },
  // Centred on the option's top edge, right-aligned with the option, clear
  // of the answer text.  (No zero-height box: Yoga would squeeze the text.)
  anchored: {
    position: 'absolute',
    zIndex: 9999,
    alignItems: 'flex-end',
    paddingRight: spacing.md,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    // primaryFill (same in both modes) under white text: 5.4:1.
    backgroundColor: '#5B52F0',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  text: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
    fontVariant: ['tabular-nums'],
  },
});
