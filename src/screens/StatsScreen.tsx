import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { getLocalWords, getEffectiveVocab } from '../services/vocabularyService';
import { ScreenHeader } from '../components/ScreenHeader';
import { ProgressBar } from '../components/ProgressBar';
import { ActionRow } from '../components/ActionRow';
import { StageBadge, STAGE_META, STAGE_ORDER } from '../components/StageBadge';
import { getTheme, spacing, radius, typography, toneColors } from '../utils/theme';
import { dailyGoal } from '../utils/dailyAllowance';
import { groupByStage } from '../utils/reviewQueue';
import { quizStatsRate, countMet, metWords as metWordsOf } from '../utils/progressStats';

const localVocabularyStatic = getLocalWords();

export const StatsScreen: React.FC<{ navigation?: any }> = () => {
  useIsFocused();
  const navigation = useNavigation<any>();
  const { state } = useApp();
  const theme = getTheme(state.darkMode);

  // Custom words are part of the effective vocabulary; every number below is
  // derived from stored wordProgress for these words only.
  const effectiveVocab = getEffectiveVocab(localVocabularyStatic, state.customWords);
  const stageGroups = groupByStage(effectiveVocab, state.wordProgress, Date.now());
  const metWords = metWordsOf(effectiveVocab, state.wordProgress);
  const metCount = countMet(effectiveVocab, state.wordProgress);
  const difficultCount = stageGroups.difficult.length;

  // Daily goal: the same numbers Home shows.
  const { done: goalDone, target: goalTotal } = dailyGoal(state);

  let usedSum = 0;
  let recallSum = 0;
  for (const w of metWords) {
    const p = state.wordProgress[w.id];
    usedSum += p.usedCorrect;
    recallSum += p.recallCorrect;
  }
  // Only answers counted since this version: earlier counts may be made up by
  // the pre-Sprint 7 migration (A9, utils/progressStats.ts).
  const quizRate = quizStatsRate(state.quizStats);

  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <ScreenHeader title="İstatistikler" subtitle="Öğrenme yolculuğun" theme={theme} />

        {/* ── Daily goal, streak, points ── */}
        <View style={card}>
          <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
            Bugün
          </Text>
          <View style={styles.goalHeader}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Günlük hedef</Text>
            <Text style={[styles.value, { color: theme.text }]}>{goalDone} / {goalTotal} ders</Text>
          </View>
          <ProgressBar
            value={goalDone}
            max={goalTotal}
            theme={theme}
            accessibilityLabel="Günlük hedef"
            valueText={`${goalDone} / ${goalTotal} ders`}
            height={10}
          />

          <View style={styles.metricRow}>
            <View
              style={[styles.metric, { backgroundColor: theme.surfaceSecondary }]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={`Çalışma serisi: ${state.streak} gün`}
            >
              <Ionicons name="flame" size={20} color={theme.streak} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <View>
                <Text style={[styles.metricValue, { color: theme.text }]}>{state.streak} gün</Text>
                <Text style={[styles.metricLabel, { color: theme.textSecondary }]}>Çalışma serisi</Text>
              </View>
            </View>
            <View
              style={[styles.metric, { backgroundColor: theme.surfaceSecondary }]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={`Toplam puan: ${state.xp}`}
            >
              <Ionicons name="star" size={20} color={theme.xp} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <View>
                <Text style={[styles.metricValue, { color: theme.text }]}>{state.xp} puan</Text>
                <Text style={[styles.metricLabel, { color: theme.textSecondary }]}>Toplam</Text>
              </View>
            </View>
          </View>
          <Text style={[styles.note, { color: theme.textSecondary }]}>
            Çalışma serisi, çalıştığın günleri sayar. Puan yalnızca testteki ilk denemede doğru cevaplardan ve doğrulanmış cümlelerden gelir; İngilizce seviyeni göstermez.
          </Text>
        </View>

        {metCount === 0 ? (
          <View style={[card, styles.emptyCard]}>
            <Ionicons name="stats-chart-outline" size={40} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={[styles.emptyTitle, { color: theme.text }]} accessibilityRole="header">
              Henüz istatistik yok
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              İlk dersi tamamladığında kelimelerinin aşamaları ve doğru oranın burada görünür.
            </Text>
          </View>
        ) : (
          <>
            {/* ── Words met + first-attempt rate ── */}
            <View style={card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                Kelimelerin
              </Text>
              <View style={styles.statRow}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Tanıştığın kelime</Text>
                <Text style={[styles.value, { color: theme.text }]}>{metCount}</Text>
              </View>
              <View style={styles.statRow}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>İlk denemede doğru oranı</Text>
                <Text style={[styles.value, { color: theme.text }]}>
                  {quizRate.percent !== null ? `%${quizRate.percent}` : 'Yeterli veri yok'}
                </Text>
              </View>
              <Text style={[styles.note, { color: theme.textSecondary }]}>
                {quizRate.percent !== null
                  ? 'Testlerde her sorunun yalnızca ilk cevabı sayılır; tekrar denemeler ve cümleler dahil değildir.'
                  : `Oran, en az ${quizRate.needed} test cevabından sonra görünür (şu an ${quizRate.answered}).`}
                {state.quizStats.since
                  ? ' Eski kayıtlarda bu ayrım olmadığı için yalnızca bu sürümden sonraki cevaplar sayılır.'
                  : ''}
              </Text>
            </View>

            {/* ── Stage breakdown ── */}
            <View style={card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                Aşamalara göre kelimeler
              </Text>
              {STAGE_ORDER.map(stage => {
                const count = stageGroups[stage].length;
                return (
                  <View key={stage} style={styles.stageRow}>
                    {/* Read once, by the bar: "Öğreniliyor aşaması, 17 / 20 kelime".
                        The badge and the bare count would repeat it (the count alone
                        was read without context). */}
                    <View style={styles.stageTop} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      <StageBadge stage={stage} theme={theme} />
                      <Text style={[styles.value, { color: theme.text }]}>{count}</Text>
                    </View>
                    <ProgressBar
                      value={count}
                      max={metCount}
                      theme={theme}
                      accessibilityLabel={`${STAGE_META[stage].label} aşaması`}
                      valueText={`${count} / ${metCount} kelime`}
                      color={toneColors(theme, STAGE_META[stage].tone).fg}
                      height={6}
                    />
                  </View>
                );
              })}
              <ActionRow
                icon="library-outline"
                title="Kelime Havuzu"
                subtitle="Tüm kelimeleri aşamalarıyla gör"
                onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'all' })}
                theme={theme}
              />
              {difficultCount > 0 && (
                <ActionRow
                  icon="flag-outline"
                  title="Zorlu kelimeler"
                  badge={difficultCount}
                  onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'difficult' })}
                  theme={theme}
                  tone="warning"
                />
              )}
            </View>

            {/* ── Verified active use ── */}
            <View style={card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]} accessibilityRole="header">
                Kullanım kanıtı
              </Text>
              <View style={styles.statRow}>
                <Text style={[styles.label, { color: theme.textSecondary, flex: 1 }]}>
                  Cümlede doğru kullanım (doğrulanmış)
                </Text>
                <Text style={[styles.value, { color: theme.text }]}>{usedSum}</Text>
              </View>
              <View style={styles.statRow}>
                <Text style={[styles.label, { color: theme.textSecondary, flex: 1 }]}>
                  Türkçeden İngilizceye doğru seçim
                </Text>
                <Text style={[styles.value, { color: theme.text }]}>{recallSum}</Text>
              </View>
              <Text style={[styles.note, { color: theme.textSecondary }]}>
                Çoktan seçmeli sorular tanıma ve hatırlama alıştırmasıdır; serbest konuşma ölçümü değildir.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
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

  goalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: { ...typography.body, fontSize: 15 },
  value: { ...typography.bodyBold },
  note: { ...typography.caption, lineHeight: 19 },

  metricRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  metric: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.sm,
    padding: spacing.sm + 4,
  },
  metricValue: { ...typography.bodyBold },
  metricLabel: { ...typography.caption },

  stageRow: { gap: 6 },
  stageTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  emptyCard: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  emptyTitle: { ...typography.h4, textAlign: 'center' },
  emptySub: { ...typography.body, textAlign: 'center', lineHeight: 22 },
});
