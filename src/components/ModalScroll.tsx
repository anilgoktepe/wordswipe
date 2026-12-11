import React, { useRef } from 'react';
import { ScrollView, View, StyleProp, ViewStyle, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '../utils/theme';

interface ModalScrollProps {
  children: React.ReactNode;
  /** Layout of the card's content (e.g. alignItems / gap) — it moves in here. */
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * Pinned below the scrolling content, never scrolled away: a confirm dialog's
   * action buttons, so they stay reachable however large the text is.
   */
  footer?: React.ReactNode;
}

/**
 * Wraps a modal card's content.  At the largest accessibility text sizes a
 * dialog no longer fits on screen, and without a scroll its buttons were
 * off-screen and unreachable (measured on iPhone SE).  Content that fits
 * renders exactly as before.
 */
export const ModalScroll: React.FC<ModalScrollProps> = ({ children, contentStyle, footer }) => {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const flashedRef = useRef(false);
  const viewportRef = useRef<number | null>(null);
  const contentRef = useRef(0);
  // Leaves room for the overlay margin and the card's own padding.
  const maxHeight = height - insets.top - insets.bottom - 2 * (spacing.xxl + spacing.xl);
  // When the dialog overflows, flash the indicator once: the clipped body
  // gave no sign that more was further down.
  const flashIfOverflowing = () => {
    if (!flashedRef.current && contentRef.current > (viewportRef.current ?? maxHeight)) {
      flashedRef.current = true;
      scrollRef.current?.flashScrollIndicators();
    }
  };
  const scroll = (
    <ScrollView
      ref={scrollRef}
      // With a footer the wrapper below holds the height limit and this view
      // shrinks to what the footer leaves over.
      style={footer ? { flexGrow: 0, flexShrink: 1 } : { maxHeight, flexGrow: 0, alignSelf: 'stretch' }}
      bounces={false}
      onLayout={footer ? e => { viewportRef.current = e.nativeEvent.layout.height; flashIfOverflowing(); } : undefined}
      onContentSizeChange={(_, contentHeight) => {
        contentRef.current = contentHeight;
        flashIfOverflowing();
      }}
    >
      {/* Claims the touch so the content scrolls even inside a Touchable card
          (PremiumGate's card is one, so a tap inside does not dismiss). */}
      <View style={contentStyle} onStartShouldSetResponder={() => true}>
        {children}
      </View>
    </ScrollView>
  );
  if (!footer) return scroll;
  return (
    <View style={{ maxHeight, alignSelf: 'stretch' }}>
      {scroll}
      <View>{footer}</View>
    </View>
  );
};
