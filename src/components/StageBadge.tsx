import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, Tone, toneColors, radius } from '../utils/theme';
import type { Mastery } from '../utils/srs';
import { t } from '../i18n/strings';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * How each SRS stage (srs.ts masteryOf) is named and shown.  Label and hint are
 * getters, read at render, so they follow the UI language.  The hints say
 * what the stage is made of, never what the learner "knows": a quiz answer is
 * recognition or recall, not proof of fluent use.
 */
export const STAGE_META: Record<Mastery, { label: string; icon: IconName; tone: Tone; hint: string }> = {
  new: {
    get label() { return t('stage.new'); },
    icon: 'add-circle-outline',
    tone: 'neutral',
    get hint() { return t('stage.new.hint'); },
  },
  learning: {
    get label() { return t('stage.learning'); },
    icon: 'book-outline',
    tone: 'primary',
    get hint() { return t('stage.learning.hint'); },
  },
  reviewing: {
    get label() { return t('stage.reviewing'); },
    icon: 'repeat-outline',
    tone: 'info',
    get hint() { return t('stage.reviewing.hint'); },
  },
  mastered: {
    get label() { return t('stage.mastered'); },
    icon: 'checkmark-done-outline',
    tone: 'success',
    get hint() { return t('stage.mastered.hint'); },
  },
  difficult: {
    get label() { return t('stage.difficult'); },
    icon: 'flag-outline',
    tone: 'warning',
    get hint() { return t('stage.difficult.hint'); },
  },
};

/**
 * Display order: the path a word takes, with Zorlu last as the side branch.
 * 'new' is not listed: a word only becomes part of the pool once it is graded
 * (progressStats isMet), so no listed word is ever in that stage.
 */
export const STAGE_ORDER: Mastery[] = ['learning', 'reviewing', 'mastered', 'difficult'];

interface StageBadgeProps {
  stage: Mastery;
  theme: Theme;
  style?: ViewStyle;
}

/** Icon + text, so the stage never rests on colour alone. */
export const StageBadge: React.FC<StageBadgeProps> = ({ stage, theme, style }) => {
  const meta = STAGE_META[stage];
  const { fg, bg } = toneColors(theme, meta.tone);
  return (
    <View
      accessible
      accessibilityLabel={t('stage.a11y', { label: meta.label })}
      style={[styles.badge, { backgroundColor: bg }, style]}
    >
      <Ionicons name={meta.icon} size={13} color={fg} />
      <Text style={[styles.label, { color: fg }]} maxFontSizeMultiplier={1.4}>
        {meta.label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    alignSelf: 'flex-start',
  },
  label: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
});
