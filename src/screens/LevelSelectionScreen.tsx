/**
 * src/screens/LevelSelectionScreen.tsx
 *
 * First-time onboarding flow.  Shown only when state.level is null (first launch).
 * Once level is confirmed, it is persisted and this screen never appears again.
 *
 * ─── Step structure ────────────────────────────────────────────────────────────
 *   Step 0 — Welcome / value proposition
 *   Step 1 — How it works (3 illustrated steps)
 *   Step 2 — Level selection (sets state.level → gates the whole app), with
 *            the meaning language shown (or chosen, when more than one is
 *            offered) and saved on continue — never assigned silently
 *
 * No new routes, no new AsyncStorage keys, no new AppState fields needed.
 * Completion is naturally gated by state.level being set — the navigator
 * already sends first-timers here (level === null) and never again after.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  Platform,
  Dimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp, Level } from '../context/AppContext';
import { Button } from '../components/Button';
import { getTheme, spacing, radius, typography, minTouch, iconSize } from '../utils/theme';
import { MeaningLangPicker, suggestedMeaningLang } from '../components/MeaningLangPicker';
import type { MeaningLang } from '../i18n/languages';
import { t } from '../i18n/strings';

const { width } = Dimensions.get('window');
const TOTAL_STEPS = 3;

type AppTheme = ReturnType<typeof getTheme>;

// ─── Level data (unchanged) ───────────────────────────────────────────────────

function LevelIcon({ levelKey, color, size = 28 }: { levelKey: Level; color: string; size?: number }) {
  if (levelKey === 'easy')   return <MaterialCommunityIcons name="sprout" size={size} color={color} />;
  if (levelKey === 'medium') return <MaterialCommunityIcons name="rocket" size={size} color={color} />;
  return <MaterialCommunityIcons name="fire" size={size} color={color} />;
}

// Built at render: t() follows the UI language, which is set after this
// module loads.
const levels = (): { key: Level; label: string; range: string; description: string }[] => [
  // \u2060 (word joiner) after the hyphen: at large text sizes the CEFR range
  // wrapped as "C1-" / "C2)" (A7).  The joiner itself is invisible.
  { key: 'easy',   label: t('level.easy'),   range: 'A1-\u2060A2', description: t('level.easy.desc') },
  { key: 'medium', label: t('level.medium'), range: 'B1-\u2060B2', description: t('level.medium.desc') },
  { key: 'hard',   label: t('level.hard'),   range: 'C1-\u2060C2', description: t('level.hard.desc') },
];

// ─── Onboarding data ──────────────────────────────────────────────────────────

const benefits = () => [
  {
    iconLib: 'ion' as const,
    icon: 'flash' as const,
    title: t('onboarding.benefit1.title'),
    desc: t('onboarding.benefit1.desc'),
  },
  {
    iconLib: 'mci' as const,
    icon: 'pencil-outline' as const,
    title: t('onboarding.benefit2.title'),
    desc: t('onboarding.benefit2.desc'),
  },
  {
    iconLib: 'ion' as const,
    icon: 'git-compare-outline' as const,
    title: t('onboarding.benefit3.title'),
    desc: t('onboarding.benefit3.desc'),
  },
];

const howItWorks = () => [
  {
    num: '1',
    title: t('onboarding.how1.title'),
    desc: t('onboarding.how1.desc'),
  },
  {
    num: '2',
    title: t('onboarding.how2.title'),
    desc: t('onboarding.how2.desc'),
  },
  {
    num: '3',
    title: t('onboarding.how3.title'),
    desc: t('onboarding.how3.desc'),
  },
];

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  navigation: any;
}

// ─── Component ────────────────────────────────────────────────────────────────

export const LevelSelectionScreen: React.FC<Props> = ({ navigation }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<Level | null>(null);
  const [meaning, setMeaning] = useState<MeaningLang | null>(() => suggestedMeaningLang(state.meaningLang));

  const isLastStep   = step === TOTAL_STEPS - 1;
  const buttonTitle  = isLastStep ? t('onboarding.start') : t('common.continue');
  const buttonDisabled = isLastStep && (!selected || !meaning);

  const handleNext = () => {
    if (!isLastStep) {
      setStep(s => s + 1);
      return;
    }
    if (!selected || !meaning) return;
    dispatch({ type: 'SET_MEANING_LANG', lang: meaning });
    dispatch({ type: 'SET_LEVEL', level: selected });
    navigation.replace('Main');
  };

  const handleBack = () => {
    if (step > 0) setStep(s => s - 1);
  };

  const handleSkipIntro = () => setStep(TOTAL_STEPS - 1);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safe}>

        {/* ── Step indicator ────────────────────────────────────────────── */}
        <View style={styles.stepRow}>
          {step > 0 ? (
            <TouchableOpacity
              onPress={handleBack}
              style={styles.sideBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
            >
              <Ionicons name="chevron-back" size={22} color={theme.textSecondary} />
              <Text style={[styles.sideText, { color: theme.textSecondary }]}>{t('common.back')}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.stepSpacer} />
          )}

          <View
            style={styles.dots}
            accessible
            accessibilityLabel={t('onboarding.page', { n: step + 1, total: TOTAL_STEPS })}
          >
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === step
                    ? { backgroundColor: theme.primary, width: 20 }
                    : { backgroundColor: theme.textTertiary, opacity: 0.4 },
                ]}
              />
            ))}
          </View>

          {!isLastStep ? (
            <TouchableOpacity
              onPress={handleSkipIntro}
              style={[styles.sideBtn, { justifyContent: 'flex-end' }]}
              accessibilityRole="button"
              accessibilityLabel={t('onboarding.skipA11y')}
              accessibilityHint={t('onboarding.skipHint')}
            >
              <Text style={[styles.sideText, { color: theme.primary }]}>{t('onboarding.skip')}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.stepSpacer} />
          )}
        </View>

        {/* ── Scrollable content ────────────────────────────────────────── */}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {step === 0 && <WelcomeStep theme={theme} />}
          {step === 1 && <HowItWorksStep theme={theme} />}
          {step === 2 && (
            <LevelSelectStep
              theme={theme}
              selected={selected}
              onSelect={setSelected}
              meaning={meaning}
              onMeaning={setMeaning}
            />
          )}
        </ScrollView>

        {/* ── Fixed footer CTA ──────────────────────────────────────────── */}
        <View style={[styles.footer, { borderTopColor: theme.border }]}>
          <Button
            title={buttonTitle}
            onPress={handleNext}
            disabled={buttonDisabled}
            theme={theme}
            size="lg"
            style={styles.button}
            accessibilityHint={buttonDisabled ? t('onboarding.needLevel') : undefined}
          />
          {step === 0 && (
            <Text style={[styles.freeLine, { color: theme.textSecondary }]}>
              {t('onboarding.freeLine')}
            </Text>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
};

// ─── Step 0: Welcome ──────────────────────────────────────────────────────────

const WelcomeStep: React.FC<{ theme: AppTheme }> = ({ theme }) => (
  <View style={stepStyles.wrapper}>
    {/* Calm hero: brand mark, title, one line */}
    <View style={stepStyles.hero}>
      <View
        style={[stepStyles.heroIcon, { backgroundColor: theme.primaryLight }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <MaterialCommunityIcons name="cards-outline" size={iconSize.xl} color={theme.primary} />
      </View>
      <Text style={[stepStyles.welcomeTitle, { color: theme.text }]} accessibilityRole="header">
        {t('onboarding.welcome')}
      </Text>
      <Text style={[stepStyles.welcomeSub, { color: theme.textSecondary }]}>
        {t('onboarding.welcomeSub')}
      </Text>
    </View>

    {/* Benefit rows */}
    <View style={[stepStyles.group, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {benefits().map((b, i, all) => (
        <View
          key={i}
          accessible
          style={[
            stepStyles.benefitRow,
            i < all.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
          ]}
        >
          <View style={[stepStyles.benefitIcon, { backgroundColor: theme.primaryLight }]}>
            {b.iconLib === 'ion'
              ? <Ionicons name={b.icon as any} size={iconSize.md} color={theme.primary} />
              : <MaterialCommunityIcons name={b.icon as any} size={iconSize.md} color={theme.primary} />
            }
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[stepStyles.benefitTitle, { color: theme.text }]}>{b.title}</Text>
            <Text style={[stepStyles.benefitDesc, { color: theme.textSecondary }]}>{b.desc}</Text>
          </View>
        </View>
      ))}
    </View>
  </View>
);

// ─── Step 1: How It Works ─────────────────────────────────────────────────────

const HowItWorksStep: React.FC<{ theme: AppTheme }> = ({ theme }) => (
  <View style={stepStyles.wrapper}>
    <View style={stepStyles.stepHeader}>
      <Text style={[stepStyles.stepTitle, { color: theme.text }]} accessibilityRole="header">
        {t('onboarding.howTitle')}
      </Text>
      <Text style={[stepStyles.stepSubtitle, { color: theme.textSecondary }]}>
        {t('onboarding.howSub')}
      </Text>
    </View>

    <View style={[stepStyles.group, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {howItWorks().map((item, i, all) => (
        <View
          key={i}
          accessible
          accessibilityLabel={t('onboarding.stepA11y', { num: item.num, title: item.title, desc: item.desc })}
          style={[
            stepStyles.howRow,
            i < all.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
          ]}
        >
          <View style={[stepStyles.howNum, { backgroundColor: theme.primaryLight }]}>
            <Text style={[stepStyles.howNumText, { color: theme.primary }]} maxFontSizeMultiplier={1.3}>
              {item.num}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[stepStyles.howTitle, { color: theme.text }]}>{item.title}</Text>
            <Text style={[stepStyles.howDesc, { color: theme.textSecondary }]}>{item.desc}</Text>
          </View>
        </View>
      ))}
    </View>
  </View>
);

// ─── Step 2: Level Selection ──────────────────────────────────────────────────

interface LevelSelectStepProps {
  theme: AppTheme;
  selected: Level | null;
  onSelect: (level: Level) => void;
  meaning: MeaningLang | null;
  onMeaning: (lang: MeaningLang) => void;
}

const LevelSelectStep: React.FC<LevelSelectStepProps> = ({ theme, selected, onSelect, meaning, onMeaning }) => (
  <View style={stepStyles.wrapper}>
    <View style={stepStyles.stepHeader}>
      <Text style={[stepStyles.stepTitle, { color: theme.text }]} accessibilityRole="header">
        {t('onboarding.levelTitle')}
      </Text>
      <Text style={[stepStyles.stepSubtitle, { color: theme.textSecondary }]}>
        {t('onboarding.levelSub')}
      </Text>
    </View>

    <View style={stepStyles.levelCards} accessibilityRole="radiogroup" accessibilityLabel={t('onboarding.levelGroup')}>
      {levels().map(lvl => {
        const isChosen = selected === lvl.key;
        return (
          <TouchableOpacity
            key={lvl.key}
            activeOpacity={0.85}
            onPress={() => onSelect(lvl.key)}
            accessibilityRole="radio"
            accessibilityLabel={`${lvl.label}, ${lvl.range}, ${lvl.description}`}
            accessibilityState={{ selected: isChosen, checked: isChosen }}
            style={[
              stepStyles.levelCard,
              {
                backgroundColor: isChosen ? theme.primaryLight : theme.surface,
                borderColor: isChosen ? theme.primary : theme.border,
                borderWidth: isChosen ? 2 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <View
              style={[
                stepStyles.levelIconBg,
                { backgroundColor: isChosen ? theme.primaryFill : theme.primaryLight },
              ]}
            >
              <LevelIcon levelKey={lvl.key} color={isChosen ? theme.onPrimary : theme.primary} size={26} />
            </View>

            <View style={stepStyles.levelContent}>
              <View style={{ flex: 1 }}>
                <Text style={[stepStyles.levelLabel, { color: theme.text }]}>{lvl.label}</Text>
                <Text style={[stepStyles.levelDesc,  { color: theme.textSecondary }]}>{lvl.description}</Text>
              </View>
              <View style={[
                stepStyles.badge,
                { backgroundColor: isChosen ? theme.surface : theme.surfaceSecondary },
              ]}>
                <Text
                  style={[stepStyles.badgeText, { color: isChosen ? theme.primary : theme.textSecondary }]}
                  maxFontSizeMultiplier={1.3}
                >
                  {lvl.range}
                </Text>
              </View>
            </View>

            <View
              style={[
                stepStyles.checkmark,
                isChosen
                  ? { backgroundColor: theme.primaryFill, borderColor: theme.primaryFill }
                  : { borderColor: theme.textTertiary },
              ]}
            >
              {isChosen && <Ionicons name="checkmark" size={16} color={theme.onPrimary} />}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
    <Text style={[stepStyles.levelDesc, { color: theme.textSecondary }]}>{t('level.cefrNote')}</Text>

    <View style={stepStyles.meaningBlock}>
      <MeaningLangPicker value={meaning} onChange={onMeaning} theme={theme} />
      <Text style={[stepStyles.levelDesc, { color: theme.textSecondary }]}>{t('meaningLang.changeLater')}</Text>
    </View>
  </View>
);

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  safe:      { flex: 1 },

  /* Step indicator row */
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  sideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minWidth: 72,
    minHeight: minTouch,
    paddingHorizontal: spacing.xs,
  },
  sideText: {
    ...typography.bodyBold,
    fontSize: 15,
  },
  stepSpacer: { minWidth: 72, minHeight: minTouch },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouch,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  /* Scroll */
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },

  /* Fixed footer */
  footer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? spacing.md : spacing.xl,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  button: { width: '100%' },
  freeLine: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
    textAlign: 'center',
  },
});

const stepStyles = StyleSheet.create({
  wrapper: {
    gap: spacing.lg,
  },

  /* Welcome hero */
  hero: {
    alignItems: 'center',
    paddingTop: spacing.md,
  },
  heroIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  welcomeTitle: {
    ...typography.h1,
    fontSize: 30,
    lineHeight: 36,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  welcomeSub: {
    ...typography.body,
    textAlign: 'center',
  },

  /* Grouped list (benefits, how it works) */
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
  benefitIcon: {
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

  /* How it works */
  stepHeader: {
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  stepTitle: {
    ...typography.h2,
  },
  stepSubtitle: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 22,
  },
  howRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  howNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  howNumText: {
    ...typography.bodyBold,
    fontFamily: 'Inter_800ExtraBold',
    fontWeight: '800',
  },
  howTitle: {
    ...typography.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 2,
  },
  howDesc: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    fontWeight: '400',
    fontSize: 14,
    lineHeight: 20,
  },

  /* Level selection */
  levelCards: {
    gap: spacing.sm + 4,
  },
  levelCard: {
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 80,
  },
  levelIconBg: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  levelLabel: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
    marginBottom: 2,
  },
  levelDesc: {
    ...typography.caption,
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  badgeText: {
    ...typography.caption,
    fontFamily: 'Inter_700Bold',
    fontWeight: '700',
  },
  meaningBlock: {
    gap: spacing.xs,
  },
  checkmark: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
