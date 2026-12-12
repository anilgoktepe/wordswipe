/**
 * MonetizationModals.tsx
 *
 * Self-contained modal components for the WordSwipe freemium gate:
 *
 *   PremiumGateModal   — shown when a free user taps a premium-locked feature.
 *                        Has a clear upgrade CTA and a dismiss option.
 *
 *   AiConsentModal     — shown to a Premium user before the first detailed AI
 *                        analysis: what is sent where.  Acceptance is stored
 *                        by the parent.
 *
 * Neither modal implements payment or ad SDKs directly.
 * The `onUpgrade` callback is the integration point:
 *   • onUpgrade   → navigate to paywall / subscription screen
 */

import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { spacing, radius, typography, minTouch, iconSize, lightTheme, elevation } from '../utils/theme';
import { ModalScroll } from './ModalScroll';

// ─── Shared token type (subset of the full theme, avoids circular imports) ────
export interface ModalTheme {
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  primary: string;
  primaryLight: string;
  /** Solid fill under white text; callers passing the full theme supply it. */
  primaryFill?: string;
  onPrimary?: string;
  /** False in dark mode: the card then draws no shadow (see `elevation`). */
  castsShadow?: boolean;
}

// In dark mode `primary` is a light tint that fails under white text, so
// buttons use `primaryFill` and fall back to the light-mode fill.
const fillOf = (theme: ModalTheme) => theme.primaryFill ?? lightTheme.primaryFill;
const onFillOf = (theme: ModalTheme) => theme.onPrimary ?? lightTheme.onPrimary;

const CloseButton: React.FC<{ theme: ModalTheme; onPress: () => void }> = ({ theme, onPress }) => (
  <TouchableOpacity
    onPress={onPress}
    style={styles.closeBtn}
    accessibilityRole="button"
    accessibilityLabel="Kapat"
  >
    <Ionicons name="close" size={iconSize.lg} color={theme.textSecondary} />
  </TouchableOpacity>
);

// ─── PremiumGateModal ─────────────────────────────────────────────────────────

interface PremiumGateModalProps {
  visible: boolean;
  /** Short feature label, e.g. "20 Kelimelik Ders" */
  featureTitle: string;
  /** One-line benefit description */
  featureDescription: string;
  theme: ModalTheme;
  onClose: () => void;
  /** Navigate to paywall / subscription flow */
  onUpgrade: () => void;
}

export const PremiumGateModal: React.FC<PremiumGateModalProps> = ({
  visible,
  featureTitle,
  featureDescription,
  theme,
  onClose,
  onUpgrade,
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onClose}
  >
    <TouchableOpacity
      style={styles.overlay}
      activeOpacity={1}
      onPress={onClose}
      accessible={false}
      importantForAccessibility="no"
    >
      {/* Tap inside the card does NOT dismiss */}
      <TouchableOpacity
        activeOpacity={1}
        accessible={false}
        style={[styles.card, { backgroundColor: theme.surface }, elevation(theme, 'lg')]}
        accessibilityViewIsModal
      >
        <CloseButton theme={theme} onPress={onClose} />

        <ModalScroll contentStyle={styles.cardContent}>
          <View
            style={[styles.iconCircle, { backgroundColor: theme.primaryLight }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <MaterialCommunityIcons name="crown" size={28} color={theme.primary} />
          </View>

          {/* Dialog headings are capped (the description is not): uncapped,
              "Premium" broke mid-word on an SE at the largest text size. */}
          <Text style={[styles.cardTitle, { color: theme.text }]} accessibilityRole="header" maxFontSizeMultiplier={2}>
            Premium Özellik
          </Text>
          <Text style={[styles.cardFeature, { color: theme.primary }]} maxFontSizeMultiplier={2}>
            {featureTitle}
          </Text>
          <Text style={[styles.cardDesc, { color: theme.textSecondary }]}>
            {featureDescription}
          </Text>

          {/* Upgrade CTA */}
          <TouchableOpacity
            onPress={onUpgrade}
            style={[styles.primaryBtn, { backgroundColor: fillOf(theme) }]}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Premium'a Geç"
          >
            <MaterialCommunityIcons name="crown" size={18} color={onFillOf(theme)} style={{ marginRight: 8 }} />
            <Text style={[styles.primaryBtnText, { color: onFillOf(theme) }]}>Premium'a Geç</Text>
          </TouchableOpacity>

          {/* Dismiss */}
          <TouchableOpacity onPress={onClose} style={styles.textBtn} accessibilityRole="button">
            <Text style={[styles.textBtnText, { color: theme.textSecondary }]}>
              Şimdi değil
            </Text>
          </TouchableOpacity>
        </ModalScroll>
      </TouchableOpacity>
    </TouchableOpacity>
  </Modal>
);

// ─── AiConsentModal ───────────────────────────────────────────────────────────

interface AiConsentModalProps {
  visible: boolean;
  theme: ModalTheme;
  onAccept: () => void;
  onDecline: () => void;
  onOpenPrivacyPolicy: () => void;
}

/**
 * Shown to a Premium user before the first detailed analysis: the sentence
 * leaves the device for third-party AI (App Review 5.1.2(i)).
 */
export const AiConsentModal: React.FC<AiConsentModalProps> = ({
  visible,
  theme,
  onAccept,
  onDecline,
  onOpenPrivacyPolicy,
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onDecline}
  >
    <View style={styles.overlay}>
      <View style={[styles.card, { backgroundColor: theme.surface }, elevation(theme, 'lg')]} accessibilityViewIsModal>
        <CloseButton theme={theme} onPress={onDecline} />

        <ModalScroll contentStyle={styles.cardContent}>
          <Text style={[styles.cardTitle, { color: theme.text }]} accessibilityRole="header" maxFontSizeMultiplier={2}>
            Yapay zekâ analizi için onay
          </Text>
          <Text style={[styles.cardDesc, { color: theme.textSecondary }]}>
            Ayrıntılı analiz için yazdığın cümle ve hedef kelime WordSwipe sunucusuna, oradan da analiz için OpenAI'ye gönderilir. Temel dilbilgisi kontrolü cihazında yapılır; cümlen başka bir dilbilgisi hizmetine gönderilmez.{'\n\n'}
            Cümlen adınla ilişkilendirilmez ve kayıtlara yazılmaz; aynı isteğin iki kez ücretlendirilmemesi için analiz sonucu, aboneliğinle birlikte sunucuda yaklaşık bir saat tutulur ve sonra silinir.
          </Text>

          <TouchableOpacity onPress={onOpenPrivacyPolicy} style={styles.textBtn} accessibilityRole="link">
            <Text style={[styles.textBtnText, { color: theme.primary, textDecorationLine: 'underline' }]}>
              Gizlilik Politikası
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onAccept}
            style={[styles.primaryBtn, { backgroundColor: fillOf(theme) }]}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={[styles.primaryBtnText, { color: onFillOf(theme) }]}>Kabul ediyorum</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={onDecline} style={styles.textBtn} accessibilityRole="button">
            <Text style={[styles.textBtnText, { color: theme.textSecondary }]}>
              Şimdi değil
            </Text>
          </TouchableOpacity>
        </ModalScroll>
      </View>
    </View>
  </Modal>
);

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    alignItems: 'center',
  },
  cardContent: {
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  closeBtn: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: minTouch,
    height: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    ...typography.h4,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  cardFeature: {
    ...typography.bodyBold,
    textAlign: 'center',
    marginTop: -spacing.xs,
  },
  cardDesc: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    width: '100%',
    marginTop: spacing.xs,
  },
  primaryBtnText: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
    textAlign: 'center',
  },
  textBtn: {
    minHeight: minTouch,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  textBtnText: {
    ...typography.bodyBold,
    fontSize: 15,
  },
});
