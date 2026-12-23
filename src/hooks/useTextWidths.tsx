import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { measureLines } from '../utils/textFit';

/** How long a layout waits for its measurement before it shows unfitted. */
const MEASURE_TIMEOUT_MS = 500;

/**
 * Natural widths of labels at the user's text size.  Each label is laid out in
 * a hidden, unconstrained Text — one unbreakable run per line, or the whole
 * label with `whole` — and its widest line is recorded (utils/textFit).
 * Render `measurer` once, outside any ScrollView; it takes no space and is
 * hidden from VoiceOver.  A Dynamic Type change re-measures by itself.
 */
export function useTextWidths(
  labels: readonly string[],
  style: StyleProp<TextStyle>,
  { maxFontSizeMultiplier, whole = false }: { maxFontSizeMultiplier?: number; whole?: boolean } = {},
) {
  const widths = useRef(new Map<string, number>());
  const [, setVersion] = useState(0);
  // One re-render per frame, however many labels report in it.
  const frame = useRef<number | null>(null);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  const record = (label: string, width: number) => {
    if (widths.current.get(label) === width) return;
    widths.current.set(label, width);
    if (frame.current === null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        setVersion(v => v + 1);
      });
    }
  };

  const measurer = (
    <View
      style={styles.box}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {[...new Set(labels)].map(label => (
        <Text
          key={label}
          style={[style, styles.text]}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          onTextLayout={e => record(label, Math.max(0, ...e.nativeEvent.lines.map(l => l.width)))}
        >
          {whole ? label : measureLines(label)}
        </Text>
      ))}
    </View>
  );

  /** Every label's width, or null while any of them is unmeasured. */
  const measured = (of: readonly string[]): number[] | null => {
    const out: number[] = [];
    for (const label of of) {
      const w = widths.current.get(label);
      if (w === undefined) return null;
      out.push(w);
    }
    return out;
  };

  return { measured, measurer };
}

/**
 * Whether a measured layout may show: once it is measured, or after a short
 * wait for `key` (never a dead screen if a measurement does not arrive).
 */
export function useRevealAfterMeasure(ready: boolean, key: string | number, enabled = true): boolean {
  const [expired, setExpired] = useState<string | number | null>(null);
  useEffect(() => {
    if (ready || !enabled) return;
    const id = setTimeout(() => setExpired(key), MEASURE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [ready, key, enabled]);
  return ready || expired === key;
}

const styles = StyleSheet.create({
  // Wide enough that no label wraps: the widest line is the label's own width.
  box: { position: 'absolute', top: 0, left: 0, width: 4000, opacity: 0, alignItems: 'flex-start' },
  text: { flex: 0, flexShrink: 0, alignSelf: 'flex-start' },
});
