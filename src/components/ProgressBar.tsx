import React from 'react';
import { View, ViewStyle } from 'react-native';
import { Theme } from '../utils/theme';

interface ProgressBarProps {
  /** Done so far; clamped to [0, max]. */
  value: number;
  max: number;
  theme: Theme;
  /** What VoiceOver announces before the value, e.g. "Günlük hedef". */
  accessibilityLabel: string;
  /** Spoken value, e.g. "3 / 10 kelime".  Defaults to a percentage. */
  valueText?: string;
  color?: string;
  height?: number;
  style?: ViewStyle;
}

/** A plain progress track: one solid fill, no animation, readable by VoiceOver. */
export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  max,
  theme,
  accessibilityLabel,
  valueText,
  color,
  height = 8,
  style,
}) => {
  const total = max > 0 ? max : 1;
  const now = Math.min(Math.max(value, 0), total);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={valueText ? { text: valueText } : { min: 0, max: total, now }}
      style={[
        { height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: theme.surfaceSecondary },
        style,
      ]}
    >
      <View
        style={{
          width: `${(now / total) * 100}%`,
          height: '100%',
          borderRadius: height / 2,
          backgroundColor: color ?? theme.primary,
        }}
      />
    </View>
  );
};
