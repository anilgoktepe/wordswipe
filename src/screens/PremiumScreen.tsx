import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { deepLinkToSubscriptions } from 'react-native-iap';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { useSubscription } from '../hooks/useSubscription';
import { getTheme, spacing, radius, shadows } from '../utils/theme';
import {
  PRODUCT_IDS,
  ORDERED_PLANS,
  PLAN_META,
  type PlanMeta,
} from '../config/subscriptionProducts';
import { fetchPremiumPolicy } from '../services/entitlementService';
import type { PremiumPolicyAnswer } from '../config/premiumPolicy';
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL, MANAGE_SUBSCRIPTIONS_URL } from '../config/legalLinks';

interface Props {
  navigation: any;
}

type Plan = 'monthly' | 'yearly';

// ─── Benefits list ────────────────────────────────────────────────────────────
//
// Only what the app gates on Premium today (see the paywall section of the
// Sprint 6 report for the code behind each line).  Planned features are not
// listed.

const BENEFITS = [
  {
    icon: 'sparkles' as const,
    iconLib: 'ion' as const,
    title: 'Ayrıntılı yapay zekâ analizi',
    desc: 'Cümlelerin için dilbilgisi, anlam ve doğallık geri bildirimi, Türkçe açıklamalar ve güvenli düzeltmeler.',
    // The number comes from the server (GET /api/entitlement/policy); without
    // an answer the line states that a limit exists but quotes none.
    quotaNote: true,
  },
  {
    icon: 'book-open-variant' as const,
    iconLib: 'mci' as const,
    title: 'Daha uzun dersler',
    desc: '8, 10, 15 ve 20 kelimelik dersler — ücretsiz sürümde dersler 5 kelime',
  },
  {
    icon: 'calendar-check' as const,
    iconLib: 'mci' as const,
    title: 'Günlük ders sınırı yok',
    desc: 'Ücretsiz sürümde günde bir ders (reklamla +5 kelime); Premium\'da istediğin kadar',
  },
  {
    icon: 'dumbbell' as const,
    iconLib: 'mci' as const,
    title: 'Daha uzun tekrar ve pratik oturumları',
    desc: 'Tekrar, zorlandığın kelimeler ve cümle kurma oturumları 5 kelimeyle sınırlı değil',
  },
  {
    icon: 'ban' as const,
    iconLib: 'ion' as const,
    title: 'Reklamsız deneyim',
    desc: 'Hiçbir kesinti olmadan odaklanarak çalış',
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export const PremiumScreen: React.FC<Props> = ({ navigation }) => {
  const { state } = useApp();
  const theme     = getTheme(state.darkMode);

  const {
    products,
    isLoadingProducts,
    purchaseStatus,
    isRestoring,
    purchaseError,
    restoreMessage,
    purchase,
    restorePurchases,
  } = useSubscription();

  const [selectedPlan, setSelectedPlan] = useState<Plan>('yearly');
  // Server sales policy: may a purchase start, and the daily analysis limit
  // the server enforces.  null while it loads.
  const [policy, setPolicy] = useState<PremiumPolicyAnswer | null>(null);
  const dailyAnalysisLimit = policy?.dailyLimit ?? null;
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
      Alert.alert('Satın alma başarısız', 'Satın alma tamamlanamadı. Lütfen tekrar dene.', [{ text: 'Tamam' }]);
    }
  }, [purchaseError]);

  // ── Show restore result as alert ───────────────────────────────────────────
  useEffect(() => {
    if (restoreMessage) {
      Alert.alert('Satın alımları geri yükle', restoreMessage, [{ text: 'Tamam' }]);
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
    purchaseStatus === 'verifying'   ? 'Satın alma App Store ile doğrulanıyor…' :
    purchaseStatus === 'pending'     ? 'Satın alma onay bekliyor (Satın Almak İçin Sor). Onaylandığında ve doğrulandığında Premium açılır.' :
    purchaseStatus === 'unverified'  ? 'Satın alman alındı ancak henüz doğrulanamadı. Premium doğrulandığında açılır; uygulama bir sonraki açılışta yeniden deneyecek.' :
    purchaseStatus === 'not_premium' ? 'Bu satın alma etkin bir abonelik olarak doğrulanamadı. Satın alımları geri yüklemeyi deneyebilirsin.' :
    // not_for_sale / sales_unavailable: the sales line below says it.
    purchaseStatus === 'failed'      ? 'Satın alma tamamlanamadı.' :
    purchaseStatus === 'verified'    ? 'Premium etkin. Teşekkürler!' :
    null;

  // ─── Sub-component: benefit row icon ───────────────────────────────────────
  const BenefitIcon: React.FC<{ item: typeof BENEFITS[0] }> = ({ item }) => {
    if (item.iconLib === 'ion') {
      return <Ionicons name={item.icon as any} size={20} color="#7C3AED" />;
    }
    return <MaterialCommunityIcons name={item.icon as any} size={20} color="#7C3AED" />;
  };

  // ─── Sub-component: plan card ──────────────────────────────────────────────
  const PlanCard: React.FC<{ plan: PlanMeta }> = ({ plan }) => {
    const key       = plan.key as Plan;
    const isChosen  = selectedPlan === key;
    const price     = getDisplayPrice(plan);

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setSelectedPlan(key)}
        disabled={isBusy || isPremium}
        style={[
          styles.planCard,
          {
            backgroundColor: theme.surface,
            borderColor: isChosen ? '#7C3AED' : theme.border,
            borderWidth: isChosen ? 2.5 : 1.5,
          },
          isChosen && shadows.md,
        ]}
      >
        <View style={styles.planCardTop}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text style={[styles.planName, { color: theme.text }]}>{plan.displayName}</Text>
            </View>
            {isLoadingProducts ? (
              <ActivityIndicator
                size="small"
                color="#7C3AED"
                style={{ marginVertical: 4, alignSelf: 'flex-start' }}
              />
            ) : price !== null ? (
              <Text style={[styles.planPrice, { color: '#7C3AED' }]}>{price}</Text>
            ) : (
              <Text style={[styles.planNote, { color: theme.incorrect, marginVertical: 4 }]}>Fiyat yüklenemedi</Text>
            )}
            <Text style={[styles.planNote, { color: theme.textSecondary }]}>{plan.periodLabel}</Text>
          </View>
          <View style={[
            styles.radio,
            {
              borderColor: isChosen ? '#7C3AED' : theme.border,
              backgroundColor: isChosen ? '#7C3AED' : 'transparent',
            },
          ]}>
            {isChosen && <Ionicons name="checkmark" size={14} color="#fff" />}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>

        {/* ── Header gradient ────────────────────────────────────────────── */}
        <LinearGradient
          colors={['#4C1D95', '#7C3AED', '#9B5CF6']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.header}
        >
          <View style={styles.decorCircle1} />
          <View style={styles.decorCircle2} />

          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>

          <View style={styles.crownWrap}>
            <MaterialCommunityIcons name="crown" size={36} color="#FCD34D" />
          </View>
          <Text style={styles.headerTitle}>WordSwipe Premium</Text>
          <Text style={styles.headerSub}>Kelime ezberleme, İngilizceyi kullan</Text>
          <Text style={styles.headerDesc}>
            Ayrıntılı yapay zekâ analizi, daha uzun dersler ve reklamsız deneyimle daha doğru cümleler kur.
          </Text>
        </LinearGradient>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* ── Already premium state ────────────────────────────────────── */}
          {isPremium && (
            <View style={[styles.activeBanner, { backgroundColor: '#EDE9FE', borderColor: '#7C3AED' }]}>
              <Ionicons name="checkmark-circle" size={22} color="#7C3AED" />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={styles.activeBannerTitle}>Aboneliğiniz aktif</Text>
                <Text style={[styles.activeBannerSub, { color: theme.textSecondary }]}>
                  Tüm premium özelliklere erişebilirsiniz.
                </Text>
              </View>
            </View>
          )}

          {/* ── Benefits section ──────────────────────────────────────────── */}
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>
            PREMIUM İLE AÇILAN ÖZELLİKLER
          </Text>

          <View style={[styles.benefitsCard, { backgroundColor: theme.surface, borderColor: theme.cardBorder }]}>
            {BENEFITS.map((item, i) => (
              <View
                key={i}
                style={[
                  styles.benefitRow,
                  i < BENEFITS.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border },
                ]}
              >
                <View style={[styles.benefitIconWrap, { backgroundColor: '#EDE9FE' }]}>
                  <BenefitIcon item={item} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.benefitTitle, { color: theme.text }]}>{item.title}</Text>
                  <Text style={[styles.benefitDesc, { color: theme.textSecondary }]}>
                    {'quotaNote' in item
                      ? `${item.desc} ${dailyAnalysisLimit !== null
                          ? `Ayrıntılı analiz: günde ${dailyAnalysisLimit} cümleye kadar (adil kullanım)`
                          : 'Ayrıntılı analiz günlük adil kullanım sınırına tabidir.'}`
                      : item.desc}
                  </Text>
                </View>
                <Ionicons name="checkmark-circle" size={20} color="#7C3AED" />
              </View>
            ))}
          </View>

          {/* ── Plan picker (hidden when already premium) ─────────────────── */}
          {!isPremium && (
            <>
              <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: spacing.lg }]}>
                PLAN SEÇ
              </Text>

              {ORDERED_PLANS.map(plan => (
                <PlanCard key={plan.productId} plan={plan} />
              ))}
            </>
          )}

          {/* ── CTA section ───────────────────────────────────────────────── */}
          {isPremium ? (
            /* Already premium — no purchase CTA */
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => navigation.goBack()}
              style={styles.primaryCta}
            >
              <LinearGradient
                colors={['#7C3AED', '#9B5CF6']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryCtaGradient}
              >
                <Ionicons name="checkmark-circle" size={20} color="#fff" style={{ marginRight: 8 }} />
                <Text style={styles.primaryCtaText}>Geri Dön</Text>
              </LinearGradient>
            </TouchableOpacity>
          ) : (
            /* Purchase CTA */
            <>
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.primaryCta, !canBuy && styles.primaryCtaDisabled]}
                onPress={handlePurchase}
                disabled={!canBuy}
              >
                <LinearGradient
                  colors={!canBuy ? ['#A8A4E8', '#C4B5FD'] : ['#7C3AED', '#9B5CF6']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryCtaGradient}
                >
                  {isPurchasing ? (
                    <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />
                  ) : (
                    <MaterialCommunityIcons name="crown" size={20} color="#FCD34D" style={{ marginRight: 8 }} />
                  )}
                  <Text style={styles.primaryCtaText}>
                    {purchaseStatus === 'verifying' ? 'Doğrulanıyor…' : isPurchasing ? 'İşleniyor…' : 'Premium\'a Geç'}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>

              {/* Sales policy: not for sale (lasting) vs. not reachable (temporary). */}
              {policy?.sales === 'not_for_sale' && (
                <Text style={[styles.statusText, { color: theme.textSecondary }]}>
                  Premium şu anda satışta değil. Mevcut aboneliğini aşağıdan geri yükleyebilir, App Store hesap ayarlarından yönetebilirsin.
                </Text>
              )}
              {policy?.sales === 'unknown' && (
                <TouchableOpacity activeOpacity={0.7} onPress={loadPolicy} disabled={isBusy}>
                  <Text style={[styles.statusText, { color: theme.textSecondary }]}>
                    Satın alma şu anda başlatılamıyor: sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar denemek için dokun.
                  </Text>
                </TouchableOpacity>
              )}

              {!isLoadingProducts && selectedPrice === null && (
                <Text style={[styles.statusText, { color: theme.textSecondary }]}>
                  Fiyat App Store'dan yüklenemedi. İnternet bağlantını kontrol edip daha sonra tekrar dene.
                </Text>
              )}

              {purchaseStatusText && (
                <Text style={[styles.statusText, { color: theme.textSecondary }]}>{purchaseStatusText}</Text>
              )}

              {/* Auto-renewal disclosure */}
              <Text style={[styles.disclosureText, { color: theme.textTertiary }]}>
                {selectedPlanMeta.displayName}: {selectedPrice ?? 'fiyat yüklenemedi'} · {selectedPlanMeta.periodLabel}.{' '}
                Ödeme, satın alma onaylandığında Apple ID hesabından alınır. Abonelik, dönem bitmeden en az 24 saat önce iptal edilmezse aynı süre için otomatik olarak yenilenir ve yenileme ücreti dönem bitmeden önceki 24 saat içinde Apple ID hesabından tahsil edilir. Aboneliğini App Store hesap ayarlarından yönetebilir veya iptal edebilirsin.
              </Text>

              {/* Restore button */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={restorePurchases}
                disabled={isBusy}
                style={[styles.restoreBtn, isBusy && { opacity: 0.5 }]}
              >
                {isRestoring ? (
                  <ActivityIndicator size="small" color={theme.textSecondary} />
                ) : (
                  <Text style={[styles.restoreBtnText, { color: theme.textSecondary }]}>
                    Satın alımları geri yükle
                  </Text>
                )}
              </TouchableOpacity>

              {/* Continue free */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => navigation.goBack()}
                disabled={isBusy}
                style={[styles.secondaryCta, isBusy && { opacity: 0.4 }]}
              >
                <Text style={[styles.secondaryCtaText, { color: theme.textSecondary }]}>
                  Şimdilik ücretsiz devam et
                </Text>
              </TouchableOpacity>
            </>
          )}

          {isPremium && (
            <>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleManageSubscription}
                style={styles.restoreBtn}
              >
                <Text style={[styles.restoreBtnText, { color: theme.textSecondary }]}>
                  Aboneliği yönet
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={restorePurchases}
                disabled={isBusy}
                style={[styles.restoreBtn, isBusy && { opacity: 0.5 }]}
              >
                {isRestoring ? (
                  <ActivityIndicator size="small" color={theme.textSecondary} />
                ) : (
                  <Text style={[styles.restoreBtnText, { color: theme.textSecondary }]}>
                    Satın alımları geri yükle
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {/* ── Legal links ───────────────────────────────────────────────── */}
          <View style={styles.legalRow}>
            <TouchableOpacity onPress={() => openLink(PRIVACY_POLICY_URL)}>
              <Text style={[styles.legalLink, { color: theme.textSecondary }]}>Gizlilik Politikası</Text>
            </TouchableOpacity>
            <Text style={[styles.legalLink, { color: theme.textTertiary, textDecorationLine: 'none' }]}>·</Text>
            <TouchableOpacity onPress={() => openLink(TERMS_OF_USE_URL)}>
              <Text style={[styles.legalLink, { color: theme.textSecondary }]}>Kullanım Koşulları (EULA)</Text>
            </TouchableOpacity>
          </View>

          {/* ── Trust copy ────────────────────────────────────────────────── */}
          {!isPremium && (
            <View style={styles.trustRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={theme.textTertiary} />
              <Text style={[styles.trustText, { color: theme.textTertiary }]}>
                İstediğin zaman iptal edebilirsin. Ücretsiz sürüm her zaman kullanılabilir.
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

  /* Header */
  header: {
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.lg,
    overflow: 'hidden',
  },
  decorCircle1: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(255,255,255,0.06)',
    top: -60,
    right: -60,
  },
  decorCircle2: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(255,255,255,0.04)',
    bottom: -30,
    left: -40,
  },
  backBtn: {
    position: 'absolute',
    top: spacing.xl,
    right: spacing.lg,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  crownWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#fff',
    fontFamily: 'Inter_800ExtraBold',
    textAlign: 'center',
    marginBottom: 6,
  },
  headerSub: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FCD34D',
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
    marginBottom: 10,
  },
  headerDesc: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.82)',
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 300,
  },

  /* Scroll */
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },

  /* Active premium banner */
  activeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.xl,
    borderWidth: 1.5,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  activeBannerTitle: {
    fontSize: 15,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    color: '#7C3AED',
    marginBottom: 2,
  },
  activeBannerSub: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },

  /* Section label */
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    fontFamily: 'Inter_700Bold',
    marginBottom: spacing.sm,
  },

  /* Benefits card */
  benefitsCard: {
    borderRadius: radius.xl,
    borderWidth: 1.5,
    overflow: 'hidden',
    ...Platform.select({
      ios:     { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8 },
      android: { elevation: 2 },
      default: {},
    }),
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    gap: spacing.md,
  },
  benefitIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  benefitTitle: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    marginBottom: 2,
  },
  benefitDesc: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    lineHeight: 17,
  },

  /* Plan cards */
  planCard: {
    borderRadius: radius.xl,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  planCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  planName: {
    fontSize: 15,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    marginBottom: 3,
  },
  planPrice: {
    fontSize: 22,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
    marginBottom: 3,
  },
  planNote: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
  },
  radio: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  /* CTAs */
  primaryCta: {
    borderRadius: radius.full,
    overflow: 'hidden',
    marginTop: spacing.md,
  },
  primaryCtaDisabled: {
    opacity: 0.9,
  },
  primaryCtaGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: spacing.xl,
  },
  primaryCtaText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    fontFamily: 'Inter_800ExtraBold',
  },
  restoreBtn: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
    marginTop: spacing.xs,
    minHeight: 36,
    justifyContent: 'center',
  },
  restoreBtnText: {
    fontSize: 13,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },
  secondaryCta: {
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  secondaryCtaText: {
    fontSize: 14,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },

  statusText: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    lineHeight: 19,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  disclosureText: {
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    lineHeight: 16,
    marginTop: spacing.sm,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  legalLink: {
    fontSize: 12,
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
