import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, Tone, toneColors, radius, spacing, typography } from '../utils/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface ActionRowProps {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  theme: Theme;
  tone?: Tone;
  /** A count or short tag shown before the chevron, e.g. a due-review count. */
  badge?: string | number;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
}

/** One tappable list row: icon, title, optional subtitle and count, chevron. */
export const ActionRow: React.FC<ActionRowProps> = ({
  icon,
  title,
  subtitle,
  onPress,
  theme,
  tone = 'primary',
  badge,
  disabled,
  accessibilityHint,
  style,
}) => {
  const { fg, bg } = toneColors(theme, tone);
  const label = [title, badge !== undefined ? String(badge) : null, subtitle].filter(Boolean).join(', ');
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={[
        styles.row,
        { backgroundColor: theme.surface, borderColor: theme.border },
        disabled && { opacity: 0.5 },
        style,
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={20} color={fg} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: theme.textSecondary }]} numberOfLines={3}>{subtitle}</Text>
        ) : null}
      </View>
      {badge !== undefined ? (
        <View style={[styles.badge, { backgroundColor: bg }]}>
          <Text style={[styles.badgeText, { color: fg }]} maxFontSizeMultiplier={1.4}>{badge}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: {
    flex: 1,
  },
  title: {
    ...typography.bodyBold,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 19,
    marginTop: 2,
  },
  badge: {
    minWidth: 28,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  badgeText: {
    fontSize: 13,
    fontFamily: 'Inter_700Bold',
  },
});
