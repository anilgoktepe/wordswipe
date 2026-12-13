import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, brand, typography } from '../utils/theme';
import { WEEK_STRIP_LABEL, weekStripModel } from '../utils/weekStrip';

interface WeekStripProps {
  now: number;
  /** AppState.streak (already lapsed to 0 by the reducer). */
  streak: number;
  lastStudyDate: unknown;
  /** 'brand' on the brand gradient (BrandSurface), 'plain' on a theme surface. */
  surface: 'brand' | 'plain';
  theme: Theme;
}

const DOT = 32;
const LABEL_SCALE_MAX = 1.3;

/**
 * The last seven days, today on the right (utils/weekStrip).  A study day is a
 * filled disc with a check; today, not yet studied, is an open ring; a day
 * with no record is a small dot — never drawn as missed.  One VoiceOver
 * element with a summary instead of seven stops.
 */
export const WeekStrip: React.FC<WeekStripProps> = ({ now, streak, lastStudyDate, surface, theme }) => {
  const model = weekStripModel({ now, streak, lastStudyDate });
  const onBrand = surface === 'brand';
  const color = {
    doneFill: onBrand ? brand.onBrand : theme.reward.ember.ink,
    doneCheck: onBrand ? brand.gradient[0] : theme.surface,
    todayRing: onBrand ? brand.onBrand : theme.primary,
    unknown: onBrand ? brand.onBrandSecondary : theme.textTertiary,
    label: onBrand ? brand.onBrandSecondary : theme.textSecondary,
    todayLabel: onBrand ? brand.onBrand : theme.text,
  };

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${WEEK_STRIP_LABEL}. ${model.accessibilityValue}`}
      style={styles.row}
    >
      {model.days.map(day => (
        <View key={day.key} style={styles.day}>
          <View style={styles.dotBox}>
            {day.state === 'done' ? (
              <View style={[styles.disc, { backgroundColor: color.doneFill }]}>
                <Ionicons name="checkmark" size={16} color={color.doneCheck} />
              </View>
            ) : day.state === 'today' ? (
              <View style={[styles.disc, styles.todayRing, { borderColor: color.todayRing }]} />
            ) : (
              <View style={[styles.unknown, { backgroundColor: color.unknown }]} />
            )}
          </View>
          <Text
            style={[
              styles.label,
              { color: day.isToday ? color.todayLabel : color.label },
              day.isToday && styles.todayLabel,
            ]}
            maxFontSizeMultiplier={LABEL_SCALE_MAX}
          >
            {day.label}
          </Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: 4, minWidth: DOT },
  dotBox: { width: DOT, height: DOT, alignItems: 'center', justifyContent: 'center' },
  disc: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: 'center', justifyContent: 'center' },
  todayRing: { borderWidth: 2 },
  unknown: { width: 6, height: 6, borderRadius: 3 },
  label: { ...typography.caption, fontSize: 12, lineHeight: 16 },
  todayLabel: { fontFamily: 'Inter_700Bold' },
});
