import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { progressVocab } from '../utils/meaningVocab';
import { useVocabulary } from '../hooks/useVocabulary';
import { ScreenHeader } from '../components/ScreenHeader';
import { getTheme, spacing, radius, typography } from '../utils/theme';
import { quizStatsRate, countStudied } from '../utils/progressStats';
import { t, tn } from '../i18n/strings';

// At this text size the two tiles stack (as My Words' buttons do).
const COMPACT_FONT_SCALE = 1.35;

export const StatsScreen: React.FC<{ navigation?: any }> = () => {
  useIsFocused();
  const navigation = useNavigation<any>();
  const { state } = useApp();
  const { vocabulary } = useVocabulary();
  const theme = getTheme(state.darkMode);
  const { fontScale } = useWindowDimensions();

  // Phase 1.1: only measured numbers — streak, points, studied words and the
  // first-attempt quiz rate.  The SRS stages and the daily lesson goal belong
  // to the old lesson model and left the UX (their data is kept).
  // Built-in and custom words, nothing shadowed (meaningVocab progressVocab).
  const effectiveVocab = progressVocab(vocabulary, state.customWords);
  const studiedCount = countStudied(effectiveVocab, state.wordProgress, state.cardsSeenWordIds);
  // Only answers counted since this version: earlier counts may be made up by
  // the pre-Sprint 7 migration (A9, utils/progressStats.ts).
  const quizRate = quizStatsRate(state.quizStats);
  const quizRateText = quizRate.percent !== null ? t('stats.rateValue', { n: quizRate.percent }) : t('stats.rateNone');

  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* WordSwipe Global: this is the Profile tab; Settings opens from here. */}
        <ScreenHeader
          title={t('profile.title')}
          subtitle={t('stats.subtitle')}
          theme={theme}
          right={
            <TouchableOpacity
              onPress={() => navigation.navigate('Settings')}
              style={styles.settingsBtn}
              accessibilityRole="button"
              accessibilityLabel={t('profile.settingsA11y')}
            >
              <Ionicons name="settings-outline" size={24} color={theme.text} />
            </TouchableOpacity>
          }
        />

        {/* ── Streak, points ── */}
        <View style={card}>
          <View style={fontScale >= COMPACT_FONT_SCALE ? styles.metricColumn : styles.metricRow}>
            <View
              style={[styles.metric, { backgroundColor: theme.surfaceSecondary }]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={t('home.streakA11y', { n: state.streak })}
            >
              <Ionicons name="flame" size={20} color={theme.streak} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <View style={styles.metricText}>
                <Text style={[styles.metricValue, { color: theme.text }]}>{tn('home.streakValue', state.streak)}</Text>
                <Text style={[styles.metricLabel, { color: theme.textSecondary }]}>{t('stats.streakLabel')}</Text>
              </View>
            </View>
            <View
              style={[styles.metric, { backgroundColor: theme.surfaceSecondary }]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={t('home.xpA11y', { n: state.xp })}
            >
              <Ionicons name="star" size={20} color={theme.xp} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <View style={styles.metricText}>
                <Text style={[styles.metricValue, { color: theme.text }]}>{t('common.xpValue', { n: state.xp })}</Text>
                <Text style={[styles.metricLabel, { color: theme.textSecondary }]}>{t('stats.total')}</Text>
              </View>
            </View>
          </View>
          <Text style={[styles.note, { color: theme.textSecondary }]}>
            {t('stats.note')}
          </Text>
        </View>

        {studiedCount === 0 ? (
          <View style={[card, styles.emptyCard]}>
            <Ionicons name="stats-chart-outline" size={40} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={[styles.emptyTitle, { color: theme.text }]} accessibilityRole="header">
              {t('stats.emptyTitle')}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              {t('stats.emptySub')}
            </Text>
          </View>
        ) : (
          <>
            {/* ── Words studied + first-attempt rate ── */}
            <View style={card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                {t('stats.wordsTitle')}
              </Text>
              <View style={styles.statRow} accessible accessibilityRole="text" accessibilityLabel={t('home.studiedA11y', { n: studiedCount })}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>{t('stats.studied')}</Text>
                <Text style={[styles.value, { color: theme.text }]}>{studiedCount}</Text>
              </View>
              <View style={styles.statRow} accessible accessibilityRole="text" accessibilityLabel={t('stats.rateA11y', { value: quizRateText })}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>{t('stats.rateLabel')}</Text>
                <Text style={[styles.value, { color: theme.text }]}>{quizRateText}</Text>
              </View>
              <Text style={[styles.note, { color: theme.textSecondary }]}>
                {quizRate.percent !== null
                  ? t('stats.rateNoteOk')
                  : t('stats.rateNoteWait', { needed: quizRate.needed, answered: quizRate.answered })}
                {state.quizStats.since
                  ? ` ${t('stats.sinceNote')}`
                  : ''}
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  settingsBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  container: { flex: 1 },
  scroll: { paddingBottom: spacing.xxl, flexGrow: 1 },

  card: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sectionTitle: { ...typography.bodyBold },

  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: { ...typography.body, fontSize: 15, flexShrink: 1 },
  value: { ...typography.bodyBold },
  note: { ...typography.caption, lineHeight: 19 },

  metricRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  metricColumn: { gap: spacing.sm, marginTop: spacing.xs },
  metric: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.sm,
    padding: spacing.sm + 4,
  },
  metricText: { flexShrink: 1 },
  metricValue: { ...typography.bodyBold },
  metricLabel: { ...typography.caption },


  emptyCard: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  emptyTitle: { ...typography.h4, textAlign: 'center' },
  emptySub: { ...typography.body, textAlign: 'center', lineHeight: 22 },
});
