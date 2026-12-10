import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, Tone, toneColors, radius, spacing, typography, minTouch } from '../utils/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const DEFAULT_ICON: Record<Tone, IconName> = {
  neutral: 'information-circle-outline',
  primary: 'information-circle',
  info: 'information-circle',
  success: 'checkmark-circle',
  warning: 'alert-circle',
  error: 'close-circle',
};

interface NoticeProps {
  tone: Tone;
  message: string;
  title?: string;
  icon?: IconName;
  theme: Theme;
  action?: { label: string; onPress: () => void; disabled?: boolean };
  style?: ViewStyle;
}

/** An inline status message: icon + text in a tinted block, never colour alone. */
export const Notice: React.FC<NoticeProps> = ({ tone, message, title, icon, theme, action, style }) => {
  const { fg, bg } = toneColors(theme, tone);
  return (
    <View style={[styles.box, { backgroundColor: bg }, style]}>
      <View
        style={styles.row}
        accessible
        accessibilityRole="text"
        accessibilityLabel={title ? `${title}. ${message}` : message}
      >
        <Ionicons name={icon ?? DEFAULT_ICON[tone]} size={20} color={fg} style={styles.icon} />
        <View style={{ flex: 1 }}>
          {title ? <Text style={[styles.title, { color: fg }]}>{title}</Text> : null}
          <Text style={[styles.message, { color: title ? theme.text : fg }]}>{message}</Text>
        </View>
      </View>
      {action ? (
        <TouchableOpacity
          onPress={action.onPress}
          disabled={action.disabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!action.disabled }}
          style={[styles.action, action.disabled && { opacity: 0.5 }]}
        >
          <Text style={[styles.actionText, { color: fg }]}>{action.label}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  icon: {
    marginRight: 10,
    marginTop: 1,
  },
  title: {
    ...typography.bodyBold,
    fontSize: 15,
    marginBottom: 2,
  },
  message: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 20,
  },
  action: {
    alignSelf: 'flex-start',
    minHeight: minTouch,
    justifyContent: 'center',
    marginLeft: 30,
  },
  actionText: {
    ...typography.bodyBold,
    fontSize: 15,
  },
});
