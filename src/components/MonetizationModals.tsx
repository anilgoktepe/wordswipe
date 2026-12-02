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
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { spacing, radius } from '../utils/theme';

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
}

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
    >
      {/* Tap inside the card does NOT dismiss */}
      <TouchableOpacity
        activeOpacity={1}
        style={[styles.card, { backgroundColor: theme.surface }]}
      >
        {/* Crown icon */}
        <View style={styles.iconCircle}>
          <MaterialCommunityIcons name="crown" size={32} color="#F59E0B" />
        </View>

        <Text style={[styles.cardTitle, { color: theme.text }]}>
          Premium Özellik
        </Text>
        <Text style={[styles.cardFeature, { color: '#7C3AED' }]}>
          {featureTitle}
        </Text>
        <Text style={[styles.cardDesc, { color: theme.textSecondary }]}>
          {featureDescription}
        </Text>

        {/* Upgrade CTA */}
        <TouchableOpacity
          onPress={onUpgrade}
          style={styles.upgradeBtn}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="crown" size={16} color="#fff" style={{ marginRight: 6 }} />
          <Text style={styles.upgradeBtnText}>Premium'a Geç</Text>
        </TouchableOpacity>

        {/* Dismiss */}
        <TouchableOpacity onPress={onClose} style={styles.dismissLink}>
          <Text style={[styles.dismissText, { color: theme.textTertiary }]}>
            Şimdi değil
          </Text>
        </TouchableOpacity>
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
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          Yapay zekâ analizi için onay
        </Text>
        <Text style={[styles.cardDesc, { color: theme.textSecondary }]}>
          Ayrıntılı analiz için yazdığın cümle ve hedef kelime WordSwipe sunucusuna, oradan da analiz için OpenAI'ye ve dilbilgisi kontrolü için LanguageTool'a gönderilir. Sunucuya ulaşılamazsa cümle, dilbilgisi kontrolü için cihazından doğrudan LanguageTool'a gönderilebilir.{'\n\n'}
          Cümlen adınla ilişkilendirilmez ve kayıtlara yazılmaz; aynı isteğin iki kez ücretlendirilmemesi için analiz sonucu, aboneliğinle birlikte sunucuda yaklaşık bir saat tutulur ve sonra silinir.
        </Text>

        <TouchableOpacity onPress={onOpenPrivacyPolicy} style={styles.dismissLink}>
          <Text style={[styles.dismissText, { color: theme.primary, textDecorationLine: 'underline' }]}>
            Gizlilik Politikası
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onAccept}
          style={styles.upgradeBtn}
          activeOpacity={0.85}
        >
          <Text style={styles.upgradeBtnText}>Kabul ediyorum</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={onDecline} style={styles.dismissLink}>
          <Text style={[styles.dismissText, { color: theme.textTertiary }]}>
            Şimdi değil
          </Text>
        </TouchableOpacity>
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
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
    // Subtle elevation
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 16 },
      android: { elevation: 10 },
      default: {},
    }),
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  cardFeature: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: -spacing.xs,
  },
  cardDesc: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  upgradeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7C3AED',
    borderRadius: radius.full,
    paddingVertical: 14,
    paddingHorizontal: spacing.xl,
    width: '100%',
    marginTop: spacing.xs,
  },
  upgradeBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
    textAlign: 'center',
  },
  dismissLink: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  dismissText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
