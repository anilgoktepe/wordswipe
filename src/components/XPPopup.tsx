/**
 * XPPopup — imperative floating "+N XP" reward badge.
 * Call xpPopupRef.current?.show(amount) to trigger.
 * Slides up and fades out automatically. Runs on native thread.
 */
import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Animated, Text, StyleSheet, View, AccessibilityInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '../hooks/useReduceMotion';

export interface XPPopupHandle {
  show: (amount: number) => void;
}

export const XPPopup = forwardRef<XPPopupHandle>((_, ref) => {
  const opacity    = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scale      = useRef(new Animated.Value(0.5)).current;
  const [amount, setAmount] = useState(1);
  const running = useRef(false);
  const reduceMotion = useReduceMotion();

  useImperativeHandle(ref, () => ({
    show(xp: number) {
      setAmount(xp);

      // Stop any in-flight animation cleanly
      opacity.stopAnimation();
      translateY.stopAnimation();
      scale.stopAnimation();
      opacity.setValue(0);
      translateY.setValue(0);
      scale.setValue(0.5);
      running.current = true;
      AccessibilityInfo.announceForAccessibility(`${xp} puan kazandın`);

      if (reduceMotion) {
        // No pop or float: appear in place, hold, fade.
        scale.setValue(1);
        Animated.sequence([
          Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }),
          Animated.delay(700),
          Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
        ]).start(() => { running.current = false; });
        return;
      }

      Animated.parallel([
        // Pop in, hold, fade out
        Animated.sequence([
          Animated.parallel([
            Animated.spring(scale, {
              toValue: 1,
              useNativeDriver: true,
              tension: 120,
              friction: 6,
            }),
            Animated.timing(opacity, {
              toValue: 1,
              duration: 120,
              useNativeDriver: true,
            }),
          ]),
          Animated.delay(520),
          Animated.timing(opacity, {
            toValue: 0,
            duration: 380,
            useNativeDriver: true,
          }),
        ]),
        // Float upward
        Animated.timing(translateY, {
          toValue: -72,
          duration: 1020,
          useNativeDriver: true,
        }),
      ]).start(() => { running.current = false; });
    },
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.container,
        { opacity, transform: [{ translateY }, { scale }] },
      ]}
    >
      <View style={styles.pill}>
        <Text style={styles.text}>+{amount} puan</Text>
        <Ionicons name="star" size={18} color="#FDE68A" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    zIndex: 9999,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    // primaryFill (same in both modes) under white text: 5.4:1.
    backgroundColor: '#5B52F0',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 28,
    shadowColor: '#1A1A2E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 6,
  },
  text: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
    letterSpacing: 0.3,
  },
});
