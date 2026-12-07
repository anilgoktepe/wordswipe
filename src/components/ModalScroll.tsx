import React, { useRef } from 'react';
import { ScrollView, View, StyleProp, ViewStyle, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '../utils/theme';

interface ModalScrollProps {
  children: React.ReactNode;
  /** Layout of the card's content (e.g. alignItems / gap) — it moves in here. */
  contentStyle?: StyleProp<ViewStyle>;
}

/**
 * Wraps a modal card's content.  At the largest accessibility text sizes a
 * dialog no longer fits on screen, and without a scroll its buttons were
 * off-screen and unreachable (measured on iPhone SE).  Content that fits
 * renders exactly as before.
 */
export const ModalScroll: React.FC<ModalScrollProps> = ({ children, contentStyle }) => {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const flashedRef = useRef(false);
  // Leaves room for the overlay margin and the card's own padding.
  const maxHeight = height - insets.top - insets.bottom - 2 * (spacing.xxl + spacing.xl);
  return (
    <ScrollView
      ref={scrollRef}
      style={{ maxHeight, flexGrow: 0, alignSelf: 'stretch' }}
      bounces={false}
      // When the dialog overflows, flash the indicator once: the clipped body
      // gave no sign that its buttons were further down.
      onContentSizeChange={(_, contentHeight) => {
        if (!flashedRef.current && contentHeight > maxHeight) {
          flashedRef.current = true;
          scrollRef.current?.flashScrollIndicators();
        }
      }}
    >
      {/* Claims the touch so the content scrolls even inside a Touchable card
          (PremiumGate's card is one, so a tap inside does not dismiss). */}
      <View style={contentStyle} onStartShouldSetResponder={() => true}>
        {children}
      </View>
    </ScrollView>
  );
};
