import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { deepLinkToSubscriptions } from 'react-native-iap';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { useSubscription } from '../hooks/useSubscription';
import { getTheme, brand, spacing, radius, typography, minTouch, iconSize } from '../utils/theme';
import { BrandSurface } from '../components/BrandSurface';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { ScreenHeader } from '../components/ScreenHeader';
import {
  PRODUCT_IDS,
  ORDERED_PLANS,
  PLAN_META,
  type PlanMeta,
} from '../config/subscriptionProducts';
import { fetchPremiumPolicy } from '../services/entitlementService';
import { FREE_SESSION_CAP, premiumLessonSizesText } from '../utils/monetization';
import { QUIZ_SIZE } from '../utils/practiceQuiz';
import { BACKEND_CONFIGURED } from '../config/apiConfig';
import type { PremiumPolicyAnswer } from '../config/premiumPolicy';
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL, MANAGE_SUBSCRIPTIONS_URL } from '../config/legalLinks';
import { yearlySavingsPercent } from '../utils/planSavings';
import { t } from '../i18n/strings';

interface Props {
  navigation: any;
}

type Plan = 'monthly' | 'yearly';

// ─── Benefits list ────────────────────────────────────────────────────────────
//
// Only what the app gates on Premium today (see the paywall section of the
// Sprint 6 report for the code behind each line).  Planned features are not
// listed.

// Built at render: t() follows the UI language, which is set after this
// module loads.
const benefits = () => [
  {
    icon: 'book-open-variant' as const,
    iconLib: 'mci' as const,
    title: t('premium.benefit1.title'),
    desc: t('premium.benefit1.desc', { sizes: premiumLessonSizesText(), free: FREE_SESSION_CAP }),
  },
  // No "no daily limit" line: there is no daily limit for anyone since
  // 2026-12-15 (WordSwipe Global).  No AI line: AI is out of the product.
  {
    icon: 'dumbbell' as const,
    iconLib: 'mci' as const,
    title: t('premium.benefit2.title'),
    desc: t('premium.benefit2.desc', { n: QUIZ_SIZE }),
  },
  {
    icon: 'ban' as const,
    iconLib: 'ion' as const,
    title: t('premium.benefit3.title'),
    desc: t('premium.benefit3.desc'),
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export const PremiumScreen: React.FC<Props> = ({ navigation }) => {
  const { state } = useApp();
  const theme     = getTheme(state.darkMode);

  const {
    products,
    isLoadingProducts,
    reloadProducts,
    purchaseStatus,
    isRestoring,
    purchaseError,
    restoreMessage,
    purchase,
    restorePurchases,
  } = useSubscription();

  const [selectedPlan, setSelectedPlan] = useState<Plan>('yearly');
  // Server sales policy: may a purchase start.  null while it loads.
  const [policy, setPolicy] = useState<PremiumPolicyAnswer | null>(null);
  const policyRequest = useRef(0);

  const loadPolicy = useCallback(() => {
    const id = ++policyRequest.current;
    setPolicy(null);
    fetchPremiumPolicy().then(answer => { if (policyRequest.current === id) setPolicy(answer); });
  }, []);

  useEffect(() => {
    loadPolicy();
    return () => { policyRequest.current = -1; };
  }, [loadPolicy]);

  // The purchase itself re-checks the policy; if that answer differs from the
  // one on screen, show the new one.
  useEffect(() => {
    if (purchaseStatus === 'not_for_sale' || purchaseStatus === 'sales_unavailable') loadPolicy();
  }, [purchaseStatus, loadPolicy]);

  // ── Show purchase errors as alerts ─────────────────────────────────────────
  useEffect(() => {
    if (purchaseError) {
      Alert.alert(t('premium.alertFailTitle'), t('premium.alertFailBody'), [{ text: t('common.ok') }]);
    }
  }, [purchaseError]);

  // ── Show restore result as alert ───────────────────────────────────────────
  useEffect(() => {
    if (restoreMessage) {
      Alert.alert(t('premium.restore'), restoreMessage, [{ text: t('common.ok') }]);
    }
  }, [restoreMessage]);

  // ── Store price for a plan — null when the store did not return it ────────
  function getDisplayPrice(planMeta: PlanMeta): string | null {
    return products.find(p => p.id === planMeta.productId)?.localizedPrice ?? null;
  }

  // ── Kick off purchase for the currently selected plan ─────────────────────
  async function handlePurchase() {
    const sku = selectedPlan === 'yearly'
      ? PRODUCT_IDS.YEARLY
      : PRODUCT_IDS.MONTHLY;
    await purchase(sku);
  }

  // ── Manage subscription (App Store sheet, web page as fallback) ───────────
  function handleManageSubscription() {
    deepLinkToSubscriptions().catch(() => {
      Linking.openURL(MANAGE_SUBSCRIPTIONS_URL).catch(() => {});
    });
  }

  function openLink(url: string) {
    Linking.openURL(url).catch(() => {});
  }

  // ── Convenience flags ─────────────────────────────────────────────────────
  const isPurchasing = purchaseStatus === 'purchasing' || purchaseStatus === 'verifying';
  const isBusy    = isPurchasing || isRestoring;
  const isPremium = state.isPremium;
  const selectedPlanMeta = ORDERED_PLANS.find(p => p.key === selectedPlan)!;
  const selectedPrice    = getDisplayPrice(selectedPlanMeta);
  const forSale = policy?.sales === 'for_sale';
  const canBuy = !isBusy && !isLoadingProducts && selectedPrice !== null && forSale;

  // Purchase status line under the button (cancelled / idle: nothing).
  const purchaseStatusText: string | null =
    purchaseStatus === 'verifying'   ? t('premium.status.verifying') :
    purchaseStatus === 'pending'     ? t('premium.status.pending') :
    purchaseStatus === 'unverified'  ? t('premium.status.unverified') :
    purchaseStatus === 'not_premium' ? t('premium.status.notPremium') :
    // not_for_sale / sales_unavailable: the sales line below says it.
    purchaseStatus === 'failed'      ? t('premium.status.failed') :
    purchaseStatus === 'verified'    ? t('premium.status.verified') :
    null;

  const savingsPercent = yearlySavingsPercent(
    products.find(p => p.id === PRODUCT_IDS.MONTHLY),
    products.find(p => p.id === PRODUCT_IDS.YEARLY),
  );

  const purchaseTitle =
    purchaseStatus === 'verifying' ? t('premium.verifying') : isPurchasing ? t('premium.processing') : t('premium.upgrade');

  // ─── Sub-component: benefit row icon ───────────────────────────────────────
  const BenefitIcon: React.FC<{ item: ReturnType<typeof benefits>[number] }> = ({ item }) => {
    if (item.iconLib === 'ion') {
      return <Ionicons name={item.icon as any} size={iconSize.md} color={theme.primary} />;
    }
    return <MaterialCommunityIcons name={item.icon as any} size={iconSize.md} color={theme.primary} />;
  };

  // ─── Sub-component: plan card ──────────────────────────────────────────────
  const PlanCard: React.FC<{ plan: PlanMeta }> = ({ plan }) => {
    const key       = plan.key as Plan;
    const isChosen  = selectedPlan === key;
    const price     = getDisplayPrice(plan);
    const savings   = key === 'yearly' ? savingsPercent : null;
    const disabled  = isBusy || isPremium;

    const a11yLabel = [
      plan.displayName,
      isLoadingProducts ? t('premium.priceLoadingA11y') : price ?? t('premium.priceFailedA11y'),
      plan.periodLabel,
      savings !== null ? t('premium.savingsA11y', { n: savings }) : null,
    ].filter(Boolean).join(', ');

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setSelectedPlan(key)}
        disabled={disabled}
        accessibilityRole="radio"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ selected: isChosen, checked: isChosen, disabled }}
        style={[
          styles.planCard,
          {
            backgroundColor: isChosen ? theme.primaryLight : theme.surface,
            borderColor: isChosen ? theme.primary : theme.border,
            borderWidth: isChosen ? 2 : StyleSheet.hairlineWidth,
          },
        ]}
      >
        <View style={{ flex: 1 }}>
          <View style={styles.planNameRow}>
            <Text style={[styles.planName, { color: theme.text }]}>{plan.displayName}</Text>
            {savings !== null && (
              <View style={[styles.savingsChip, { backgroundColor: theme.primaryFill }]}>
                <Text style={[styles.savingsText, { color: theme.onPrimary }]} maxFontSizeMultiplier={1.3}>
                  {t('premium.savingsChip', { n: savings })}
                </Text>
              </View>
            )}
          </View>
          {isLoadingProducts ? (
            <ActivityIndicator
              size="small"
              color={theme.primary}
              style={{ marginVertical: 4, alignSelf: 'flex-start' }}
            />
          ) : price !== null ? (
            <Text style={[styles.planPrice, { color: theme.text }]}>{price}</Text>
          ) : (
            <Text style={[styles.planNote, { color: theme.incorrect, marginVertical: 4 }]}>{t('premium.priceFailed')}</Text>
          )}
          <Text style={[styles.planNote, { color: theme.textSecondary }]}>{plan.periodLabel}</Text>
        </View>
        <View
          style={[
            styles.radio,
            {
              borderColor: isChosen ? theme.primaryFill : theme.textTertiary,
              backgroundColor: isChosen ? theme.primaryFill : 'transparent',
            },
          ]}
        >
          {isChosen && <Ionicons name="checkmark" size={16} color={theme.onPrimary} />}
        </View>
      </TouchableOpacity>
    );
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScreenHeader
          title={t('home.premium')}
          theme={theme}
          onBack={() => navigation.goBack()}
          backIcon="close"
        />

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* ── Hero ──────────────────────────────────────────────────────── */}
          <BrandSurface style={styles.hero}>
            <View
              style={styles.heroIcon}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <MaterialCommunityIcons name="crown" size={iconSize.xl} color={brand.xp} />
            </View>
            {/* Capped: uncapped, "WordSwipe" and "Premium" each broke mid-word on an SE. */}
            <Text style={styles.heroTitle} accessibilityRole="header" maxFontSizeMultiplier={1.5}>
              {t('premium.name')}
            </Text>
            {/* The hero's lines are capped below the title's ceiling so the
                hierarchy holds at every size; the feature list and the legal
                text below keep full Dynamic Type. */}
            <Text style={styles.heroSub} maxFontSizeMultiplier={2}>
              {t('home.tagline')}
            </Text>
            <Text style={styles.heroDesc} maxFontSizeMultiplier={2}>
              {t('premium.heroDesc')}
            </Text>
          </BrandSurface>

          {/* ── Already premium state ────────────────────────────────────── */}
          {isPremium && (
            <Notice
              tone="success"
              title={t('premium.activeTitle')}
              message={t('premium.activeBody')}
              theme={theme}
              style={{ marginBottom: spacing.lg }}
            />
          )}

          {/* ── Benefits section ──────────────────────────────────────────── */}
          <Text
            style={[styles.sectionLabel, { color: theme.textSecondary }]}
            accessibilityRole="header"
          >
            {t('premium.benefitsHeader')}
          </Text>

          <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {benefits().map((item, i, all) => (
              <View
                key={i}
                accessible
                style={[
                  styles.benefitRow,
                  i < all.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.border,
                  },
                ]}
              >
                <View style={[styles.benefitIconWrap, { backgroundColor: theme.primaryLight }]}>
                  <BenefitIcon item={item} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.benefitTitle, { color: theme.text }]}>{item.title}</Text>
                  <Text style={[styles.benefitDesc, { color: theme.textSecondary }]}>
                    {item.desc}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {/* ── Plan picker (hidden when already premium) ─────────────────── */}
          {!isPremium && (
            <>
              <Text
                style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: spacing.lg }]}
                accessibilityRole="header"
              >
                {t('premium.planHeader')}
              </Text>

              <View accessibilityRole="radiogroup" accessibilityLabel={t('premium.planGroup')} style={styles.planList}>
                {ORDERED_PLANS.map(plan => (
                  <PlanCard key={plan.productId} plan={plan} />
                ))}
              </View>
            </>
          )}

          {/* ── CTA section ───────────────────────────────────────────────── */}
          {isPremium ? (
            /* Already premium — no purchase CTA */
            <Button
              title={t('premium.back')}
              onPress={() => navigation.goBack()}
              theme={theme}
              size="lg"
              style={styles.primaryCta}
            />
          ) : (
            /* Purchase CTA */
            <>
              <Button
                title={purchaseTitle}
                onPress={handlePurchase}
                disabled={!canBuy && !isPurchasing}
                loading={isPurchasing}
                theme={theme}
                size="lg"
                style={styles.primaryCta}
                icon={<MaterialCommunityIcons name="crown" size={iconSize.md} color={theme.onPrimary} />}
              />

              {/* Sales policy: still loading, not for sale (lasting), not reachable (temporary). */}
              {policy === null && (
                <Text style={[styles.statusText, { color: theme.textSecondary }]}>
                  {t('premium.checkingSales')}
                </Text>
              )}
              {policy?.sales === 'not_for_sale' && (
                <Notice
                  tone="neutral"
                  message={BACKEND_CONFIGURED
                    ? t('premium.notForSale')
                    // Device test build: no backend to verify a purchase or a restore.
                    : t('premium.noBackend')}
                  theme={theme}
                  style={styles.notice}
                />
              )}
              {policy?.sales === 'unknown' && (
                <Notice
                  tone="warning"
                  message={t('premium.salesUnknown')}
                  theme={theme}
                  style={styles.notice}
                  action={{ label: t('common.retry'), onPress: loadPolicy, disabled: isBusy }}
                />
              )}

              {!isLoadingProducts && selectedPrice === null && (
                <Notice
                  tone="neutral"
                  message={t('premium.priceLoadFail')}
                  theme={theme}
                  style={styles.notice}
                  action={{ label: t('common.retry'), onPress: reloadProducts, disabled: isBusy }}
                />
              )}

              {purchaseStatusText && (
                <Text style={[styles.statusText, { color: theme.textSecondary }]}>{purchaseStatusText}</Text>
              )}

              {/* Auto-renewal disclosure */}
              <Text style={[styles.disclosureText, { color: theme.textTertiary }]}>
                {selectedPlanMeta.displayName}: {selectedPrice ?? t('premium.priceFailedA11y')} · {selectedPlanMeta.periodLabel}.{' '}
                {t('premium.disclosure')}
              </Text>

              {/* Restore — never depends on the sales policy */}
              <Button
                title={t('premium.restore')}
                onPress={restorePurchases}
                variant="outline"
                size="sm"
                disabled={isBusy && !isRestoring}
                loading={isRestoring}
                theme={theme}
                style={styles.secondaryBtn}
              />

              <Button
                title={t('premium.manage')}
                onPress={handleManageSubscription}
                variant="ghost"
                size="sm"
                theme={theme}
                accessibilityHint={t('premium.manageHint')}
              />

              {/* Continue free */}
              <Button
                title={t('premium.continueFree')}
                onPress={() => navigation.goBack()}
                variant="ghost"
                size="sm"
                disabled={isBusy}
                theme={theme}
              />
            </>
          )}

          {isPremium && (
            <>
              <Button
                title={t('premium.manage')}
                onPress={handleManageSubscription}
                variant="outline"
                size="sm"
                theme={theme}
                style={styles.secondaryBtn}
                accessibilityHint={t('premium.manageHint')}
              />
              <Button
                title={t('premium.restore')}
                onPress={restorePurchases}
                variant="ghost"
                size="sm"
                disabled={isBusy && !isRestoring}
                loading={isRestoring}
                theme={theme}
              />
            </>
          )}

          {/* ── Legal links ───────────────────────────────────────────────── */}
          <View style={styles.legalRow}>
            <TouchableOpacity
              onPress={() => openLink(PRIVACY_POLICY_URL)}
              accessibilityRole="link"
              style={styles.legalTouch}
            >
              <Text style={[styles.legalLink, { color: theme.textSecondary }]}>{t('common.privacyPolicy')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => openLink(TERMS_OF_USE_URL)}
              accessibilityRole="link"
              style={styles.legalTouch}
            >
              <Text style={[styles.legalLink, { color: theme.textSecondary }]}>{t('premium.terms')}</Text>
            </TouchableOpacity>
          </View>

          {/* ── Trust copy ────────────────────────────────────────────────── */}
          {!isPremium && (
            <View style={styles.trustRow} accessible>
              <Ionicons name="shield-checkmark-outline" size={14} color={theme.textTertiary} />
              <Text style={[styles.trustText, { color: theme.textTertiary }]}>
                {t('premium.trust')}
              </Text>
            </View>
          )}

          <View style={{ height: spacing.xxl }} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },

  scrollContent: {
    paddingHorizontal: spacing.md + 4,
    paddingTop: spacing.sm,
  },

  /* Hero */
  hero: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg + 4,
    marginBottom: spacing.lg,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    backgroundColor: brand.tint,
  },
  heroTitle: {
    ...typography.h2,
    color: brand.onBrand,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  heroSub: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
    color: brand.onBrand,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  heroDesc: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
    color: brand.onBrandSecondary,
    textAlign: 'center',
    maxWidth: 340,
  },

  /* Section label */
  sectionLabel: {
    ...typography.label,
    marginBottom: spacing.sm,
    paddingLeft: spacing.xs,
  },

  /* Benefits group */
  group: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    gap: spacing.md,
  },
  benefitIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  benefitTitle: {
    ...typography.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 2,
  },
  benefitDesc: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
  },

  /* Plan cards */
  planList: {
    gap: spacing.sm,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 88,
    gap: spacing.md,
  },
  planNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: 2,
  },
  planName: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
  },
  savingsChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  savingsText: {
    ...typography.small,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
  },
  planPrice: {
    ...typography.h3,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'Inter_800ExtraBold',
    fontWeight: '800',
  },
  planNote: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
  },
  radio: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  /* CTAs */
  primaryCta: {
    marginTop: spacing.lg,
  },
  secondaryBtn: {
    marginTop: spacing.md,
  },
  notice: {
    marginTop: spacing.sm,
  },

  statusText: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
    lineHeight: 19,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  disclosureText: {
    ...typography.small,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
    fontSize: 12,
    lineHeight: 17,
    marginTop: spacing.md,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: spacing.md,
    marginTop: spacing.sm,
  },
  legalTouch: {
    minHeight: minTouch,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  legalLink: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },

  /* Trust */
  trustRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: spacing.sm,
    marginTop: spacing.xs,
  },
  trustText: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    lineHeight: 18,
    flex: 1,
  },
});
