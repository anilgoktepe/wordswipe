import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, brand, motion, typography } from '../utils/theme';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { goalRingLabel, goalRingModel } from '../utils/goalRing';
import { tUpper } from '../i18n/strings';

interface GoalRingProps {
  /** Lessons finished today (AppState.dailyLessonsCompleted), not started ones. */
  completed: number;
  /** Lessons in today's goal (utils/dailyAllowance dailyGoal().target). */
  target: number;
  /** 'brand' on the brand gradient (BrandSurface), 'plain' on a theme surface. */
  surface: 'brand' | 'plain';
  theme: Theme;
  /** Ring diameter in pt at the default text size; the view is FRAME_SPACE larger on every side. */
  size?: number;
  /**
   * Animate growth to these values.  The caller sets it only for a lesson the
   * user has just finished and is now returning to see; any other change
   * (restore, day change, Premium switch, a change made off screen) settles.
   */
  animate?: boolean;
}

// The complete-goal frame sits outside the ring.  Its room is always kept, so
// completing the goal never moves the layout.
const FRAME_WIDTH = 2;
const FRAME_GAP = 2;
const FRAME_SPACE = FRAME_WIDTH + FRAME_GAP;

const ENTER = Easing.bezier(...motion.enter);

// The count inside grows with Dynamic Type up to this cap, and the ring grows
// with it, so the text keeps its default fit (a fixed ring clipped "DERS" at
// XXXL on the simulator).  The icon does not scale itself, so it follows the ring.
const TEXT_SCALE_MAX = 1.3;

const toDeg = (rad: number) => (rad * 180) / Math.PI;

/**
 * Today's lesson goal: one ring segment per lesson.  A finished lesson fills
 * its segment; when the goal is complete the gaps close into one ring, a frame
 * appears and a check replaces the count.  Drawn with Views only (no SVG): a
 * segment is a ring clipped to an arc by two half-width windows, with round
 * caps that also cover the clipped edges.
 *
 * At most four segments are drawn (utils/goalRing); a larger goal fills them in
 * proportion.  With no valid goal the ring shows the count alone and never
 * completes.
 *
 * Motion only follows growth the caller marks with `animate`; the first render
 * and every other change show the state as it is.  Reduce Motion: every change
 * is immediate.
 */
export const GoalRing: React.FC<GoalRingProps> = ({ completed, target, surface, theme, size: baseSize = surface === 'brand' ? 72 : 56, animate = false }) => {
  const model = goalRingModel({ completed, target });
  const reduceMotion = useReduceMotion();
  const { fontScale } = useWindowDimensions();
  const size = Math.round(baseSize * Math.min(Math.max(fontScale, 1), TEXT_SCALE_MAX));

  const onBrand = surface === 'brand';
  // The track is drawn opaque inside one faded layer: translucent caps would
  // double the alpha where they overlap an arc.
  const color = {
    track: onBrand ? brand.onBrand : theme.primaryLight,
    trackOpacity: onBrand ? brand.ringTrackOpacity : 1,
    fill: onBrand ? brand.onBrand : theme.primary,
    frame: onBrand ? brand.gold : theme.primary,
    count: onBrand ? brand.onBrand : theme.text,
    secondary: onBrand ? brand.onBrandSecondary : theme.textSecondary,
  };

  // ── Geometry ──
  const stroke = Math.round(size / 9);
  const r = (size - stroke) / 2;                        // centre line of the stroke
  const n = model.segments;
  const capDeg = n > 1 ? toDeg(stroke / 2 / r) : 0;      // a round cap reaches past its arc end
  const gapDeg = n > 1 ? toDeg((stroke * 0.5) / r) : 0;  // visible gap between two caps
  const span = 360 / n;
  const openSweep = n > 1 ? span - gapDeg - 2 * capDeg : 360;
  const startOf = (i: number) => i * span + (n > 1 ? gapDeg / 2 + capDeg : 0);
  const sweepFor = (i: number) => (i < model.filled ? (model.complete ? span : openSweep) : 0);

  // ── Motion state ──
  const sweeps = useMemo(
    () => Array.from({ length: n }, (_, i) => new Animated.Value(sweepFor(i))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, size],
  );
  const done = useRef(new Animated.Value(model.complete ? 1 : 0)).current;
  const seen = useRef({ filled: model.filled, complete: model.complete, n });

  useEffect(() => {
    const prev = seen.current;
    seen.current = { filled: model.filled, complete: model.complete, n };
    const grew = prev.n === n && (model.filled > prev.filled || (model.complete && !prev.complete));
    const settle = () => {
      sweeps.forEach((v, i) => v.setValue(sweepFor(i)));
      done.setValue(model.complete ? 1 : 0);
    };
    if (!grew || !animate || reduceMotion) { settle(); return; }

    const steps: Animated.CompositeAnimation[] = [];
    const filling = sweeps
      .map((v, i) => (i >= prev.filled && i < model.filled
        ? Animated.timing(v, { toValue: openSweep, duration: motion.slow, easing: ENTER, useNativeDriver: true })
        : null))
      .filter((a): a is Animated.CompositeAnimation => a !== null);
    if (filling.length) steps.push(Animated.stagger(motion.fast, filling));
    if (model.complete) {
      steps.push(Animated.parallel(sweeps.map(v =>
        Animated.timing(v, { toValue: span, duration: motion.base, easing: ENTER, useNativeDriver: true }))));
      steps.push(Animated.timing(done, { toValue: 1, duration: motion.slow, easing: ENTER, useNativeDriver: true }));
    }
    const run = Animated.sequence(steps);
    run.start(({ finished }) => { if (!finished) settle(); });
    return () => run.stop();
    // sweepFor, openSweep and span follow from model, n and size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.filled, model.complete, n, reduceMotion, sweeps]);

  // ── Drawing ──
  const box = size + FRAME_SPACE * 2;
  const ringBox = { position: 'absolute' as const, left: FRAME_SPACE, top: FRAME_SPACE, width: size, height: size };
  const cap = { position: 'absolute' as const, left: (size - stroke) / 2, top: 0, width: stroke, height: stroke, borderRadius: stroke / 2 };
  const rot = (v: Animated.Value) => v.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });
  // An empty arc draws nothing: no cap dots, and no edge pixel leaking past
  // its clip window (one was visible at 3x on the simulator).
  const shown = (sweep: Animated.Value | number) => (typeof sweep === 'number'
    ? (sweep > 0 ? 1 : 0)
    : sweep.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }));

  /** An arc of up to 180° starting at `start` (clockwise from 12 o'clock). */
  const arc = (key: string, start: number, sweep: Animated.Value | number, fill: string) => {
    const turn = typeof sweep === 'number' ? `${sweep}deg` : rot(sweep);
    return (
      <Animated.View key={key} style={[ringBox, { opacity: shown(sweep), transform: [{ rotate: `${start}deg` }] }]}>
        <View style={{ position: 'absolute', left: size / 2, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
          <Animated.View style={{ position: 'absolute', left: -size / 2, top: 0, width: size, height: size, transform: [{ rotate: turn }] }}>
            <View style={{ width: size / 2, height: size, overflow: 'hidden' }}>
              <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: fill }} />
            </View>
          </Animated.View>
        </View>
        <View style={[cap, { backgroundColor: fill }]} />
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate: turn }] }]}>
          <View style={[cap, { backgroundColor: fill }]} />
        </Animated.View>
      </Animated.View>
    );
  };

  const fullRing = (key: string, fill: string, opacity?: Animated.AnimatedInterpolation<number> | Animated.Value) => (
    <Animated.View key={key} style={[ringBox, { borderRadius: size / 2, borderWidth: stroke, borderColor: fill }, opacity ? { opacity } : null]} />
  );

  // Below 64 pt the inner circle is too narrow for "DERS" to clear the stroke
  // (seen at 56 on the simulator); the count stands alone and the label says it.
  const showUnit = baseSize >= 64;
  const countSize = Math.round(baseSize * 0.36);
  const ofSize = Math.round(baseSize * 0.2);
  // The count leaves before the check arrives; a shared crossfade stacked the
  // two into a blur for a few frames (seen frame by frame on the simulator).
  const countOpacity = done.interpolate({ inputRange: [0, 0.35], outputRange: [1, 0], extrapolate: 'clamp' });
  const checkOpacity = done.interpolate({ inputRange: [0.35, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const checkScale = done.interpolate({ inputRange: [0.35, 1], outputRange: [0.6, 1], extrapolate: 'clamp' });

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={goalRingLabel()}
      accessibilityValue={{ text: model.accessibilityValue }}
      style={{ width: box, height: box }}
    >
      <View style={[StyleSheet.absoluteFill, { opacity: color.trackOpacity }]}>
        {n === 1
          ? fullRing('track', color.track)
          : Array.from({ length: n }, (_, i) => arc(`t${i}`, startOf(i), openSweep, color.track))}
      </View>
      {n === 1
        ? fullRing('fill', color.fill, sweeps[0].interpolate({ inputRange: [0, 360], outputRange: [0, 1] }))
        : sweeps.map((v, i) => arc(`f${i}`, startOf(i), v, color.fill))}

      <Animated.View
        style={{ position: 'absolute', left: 0, top: 0, width: box, height: box, borderRadius: box / 2, borderWidth: FRAME_WIDTH, borderColor: color.frame, opacity: done }}
      />

      <Animated.View style={[styles.center, { opacity: countOpacity }]}>
        <Text style={[styles.count, { fontSize: countSize, color: color.count }]} maxFontSizeMultiplier={TEXT_SCALE_MAX}>
          {model.done}
          {model.target > 0 && <Text style={[styles.of, { fontSize: ofSize, color: color.secondary }]}>/{model.target}</Text>}
        </Text>
        {showUnit && <Text style={[styles.unit, { color: color.secondary }]} maxFontSizeMultiplier={TEXT_SCALE_MAX}>{tUpper('goalRing.unit')}</Text>}
      </Animated.View>
      <Animated.View style={[styles.center, { opacity: checkOpacity, transform: [{ scale: checkScale }] }]}>
        <Ionicons name="checkmark" size={Math.round(size * 0.4)} color={color.fill} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  count: { fontFamily: 'Inter_800ExtraBold', fontVariant: ['tabular-nums'] },
  of: { fontFamily: 'Inter_700Bold' },
  // Letter spacing trails the last letter too; the matching left padding keeps the word centred.
  unit: { ...typography.label, lineHeight: undefined, paddingLeft: typography.label.letterSpacing, marginTop: -2 },
});
