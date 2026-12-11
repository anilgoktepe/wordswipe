import React, { useRef } from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  StyleSheet,
  ViewStyle,
  TextStyle,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { Theme, radius, spacing, typography } from '../utils/theme';
import { hapticLight } from '../utils/haptics';

interface ButtonProps {
  title: string;
  onPress: () => void;
  /** Called when the finger comes down, before onPress. */
  onPressIn?: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  theme: Theme;
  style?: ViewStyle;
  textStyle?: TextStyle;
  disabled?: boolean;
  loading?: boolean;
  /** Pass a vector icon component (e.g. <Ionicons name="play" size={18} color="#fff" />) or a plain string. */
  icon?: React.ReactNode;
  /** Defaults to the title. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Caps Dynamic Type for the label; only for fixed-height layouts (the flashcard deck) or chrome-level secondary actions. */
  maxFontSizeMultiplier?: number;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  onPressIn,
  variant = 'primary',
  size = 'md',
  theme,
  style,
  textStyle,
  disabled,
  loading,
  icon,
  accessibilityLabel,
  accessibilityHint,
  maxFontSizeMultiplier,
}) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    onPressIn?.();
    hapticLight();
    Animated.spring(scaleAnim, {
      toValue: 0.96,
      useNativeDriver: true,
      speed: 50,
      bounciness: 0,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
      speed: 40,
      bounciness: 6,
    }).start();
  };

  // sm is the HIG minimum touch height; md/lg are the regular and hero CTAs.
  const heights = { sm: 44, md: 52, lg: 56 };
  const fontSizes = { sm: 14, md: 16, lg: 17 };
  const h = heights[size];
  const fs = fontSizes[size];

  // One solid fill per variant — no gradients — so the same action looks the
  // same on every screen and white text stays above 4.5:1 in both modes.
  const variantStyles: Record<string, { bg: string; text: string; border?: string }> = {
    primary: { bg: theme.primaryFill, text: theme.onPrimary },
    secondary: { bg: theme.primaryLight, text: theme.primary, border: theme.primary + '30' },
    outline: { bg: 'transparent', text: theme.primary, border: theme.primary },
    ghost: { bg: 'transparent', text: theme.textSecondary },
    danger: { bg: theme.incorrectLight, text: theme.incorrect },
  };

  const vs = variantStyles[variant];
  const isDisabled = !!(disabled || loading);

  return (
    <Animated.View style={[{ transform: [{ scale: scaleAnim }] }, style]}>
      <TouchableOpacity
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={isDisabled}
        activeOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: isDisabled, busy: !!loading }}
        style={[
          styles.base,
          {
            minHeight: h,
            paddingHorizontal: spacing.lg,
            backgroundColor: vs.bg,
            borderRadius: radius.full,
            borderWidth: vs.border ? 1.5 : 0,
            borderColor: vs.border || 'transparent',
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={vs.text} />
        ) : (
          <>
            {icon && typeof icon !== 'string' && (
              <View style={styles.iconWrap}>{icon}</View>
            )}
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[
                variant === 'primary' ? styles.primaryText : styles.baseText,
                { fontSize: fs, color: vs.text },
                textStyle,
              ]}
            >
              {typeof icon === 'string' ? `${icon}  ` : ''}{title}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    marginRight: 8,
  },
  primaryText: {
    fontWeight: '700',
    letterSpacing: 0.2,
    fontFamily: 'Inter_700Bold',
  },
  baseText: {
    fontWeight: '600',
    letterSpacing: 0.1,
    fontFamily: 'Inter_600SemiBold',
  },
});
