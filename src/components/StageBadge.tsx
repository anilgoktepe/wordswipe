import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, Tone, toneColors, radius } from '../utils/theme';
import type { Mastery } from '../utils/srs';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * How each SRS stage (srs.ts masteryOf) is named and shown.  The hints say
 * what the stage is made of, never what the learner "knows": a quiz answer is
 * recognition or recall, not proof of fluent use.
 */
export const STAGE_META: Record<Mastery, { label: string; icon: IconName; tone: Tone; hint: string }> = {
  new: {
    label: 'Yeni',
    icon: 'add-circle-outline',
    tone: 'neutral',
    hint: 'Kartta gördün; henüz testte cevaplamadın.',
  },
  learning: {
    label: 'Öğreniliyor',
    icon: 'book-outline',
    tone: 'primary',
    hint: 'Çalışmaya başladın; tekrarlar şimdilik birkaç gün arayla.',
  },
  reviewing: {
    label: 'Tekrarda',
    icon: 'repeat-outline',
    tone: 'info',
    hint: 'Tekrarlar artık en az bir hafta arayla geliyor.',
  },
  mastered: {
    label: 'Pekişti',
    icon: 'checkmark-done-outline',
    tone: 'success',
    hint: 'Aralıklı tekrarlarda en az üç kez doğru, aralık üç haftayı aştı; en az bir kez Türkçeden İngilizceye ya da cümlede de kullandın. Tekrarı uzun süre kaçarsa Tekrarda\'ya döner.',
  },
  difficult: {
    label: 'Zorlu',
    icon: 'flag-outline',
    tone: 'warning',
    hint: 'Testte yanlış cevapladın. Üç ayrı günde art arda ilk denemede doğru bilince buradan çıkar.',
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
      accessibilityLabel={`Aşama: ${meta.label}`}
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
