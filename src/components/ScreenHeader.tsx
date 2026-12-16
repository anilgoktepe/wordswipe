import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, spacing, typography, minTouch } from '../utils/theme';
import { t } from '../i18n/strings';

interface ScreenHeaderProps {
  title: string;
  theme: Theme;
  subtitle?: string;
  /** Pushed screens get a back chevron; top-level tab screens get a large title. */
  onBack?: () => void;
  /** 'close' for modal-style screens (an X instead of a chevron). */
  backIcon?: 'back' | 'close';
  backLabel?: string;
  right?: React.ReactNode;
}

/**
 * The one header shape: a large left-aligned title on tab screens, or an
 * inline title with a 44 pt back/close button on pushed screens.
 */
export const ScreenHeader: React.FC<ScreenHeaderProps> = ({
  title,
  theme,
  subtitle,
  onBack,
  backIcon = 'back',
  backLabel,
  right,
}) => {
  if (!onBack) {
    return (
      <View style={styles.large}>
        <View style={{ flex: 1 }}>
          {/* One line, shrunk at large text sizes: a one-word title must not break mid-word. */}
          <Text
            style={[styles.largeTitle, { color: theme.text }]}
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
          ) : null}
        </View>
        {right}
      </View>
    );
  }
  return (
    <View style={styles.inline}>
      <TouchableOpacity
        onPress={onBack}
        style={styles.side}
        accessibilityRole="button"
        accessibilityLabel={backLabel ?? (backIcon === 'close' ? t('common.close') : t('common.back'))}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <Ionicons
          name={backIcon === 'close' ? 'close' : 'chevron-back'}
          size={26}
          color={theme.text}
        />
      </TouchableOpacity>
      <View style={styles.inlineCenter}>
        {/* Bar chrome, capped like an iOS navigation bar title: uncapped, the
            one-line title truncated to "Cümle…" at the largest text sizes. */}
        <Text
          style={[styles.inlineTitle, { color: theme.text }]}
          accessibilityRole="header"
          numberOfLines={1}
          maxFontSizeMultiplier={1.5}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.inlineSubtitle, { color: theme.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={1.5}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[styles.side, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  large: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.md + 4,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  largeTitle: {
    ...typography.h2,
    fontSize: 30,
    lineHeight: 36,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 14,
    marginTop: 4,
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    minHeight: 52,
  },
  side: {
    minWidth: minTouch,
    minHeight: minTouch,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingLeft: 4,
  },
  inlineCenter: {
    flex: 1,
    alignItems: 'center',
  },
  inlineTitle: {
    ...typography.h4,
    fontSize: 17,
  },
  inlineSubtitle: {
    ...typography.caption,
    fontSize: 12,
    marginTop: 1,
  },
});
