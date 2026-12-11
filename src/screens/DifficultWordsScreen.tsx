import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  FlatList,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp, WordProgress } from '../context/AppContext';
import { getLocalWords, Word, getEffectiveVocab } from '../services/vocabularyService';
import { Button } from '../components/Button';
import { ScreenHeader } from '../components/ScreenHeader';
import { StageBadge, STAGE_META, STAGE_ORDER } from '../components/StageBadge';
import { getTheme, spacing, radius, typography, minTouch, toneColors } from '../utils/theme';
import { FREE_SESSION_CAP } from '../utils/monetization';
import { masteryOf } from '../utils/srs';
import { groupByStage } from '../utils/reviewQueue';
import { isMet, metWords, quizCorrectCount } from '../utils/progressStats';

const vocabulary = getLocalWords();

interface Props {
  navigation: any;
  route?: any;
}

type FilterTab = 'difficult' | 'learning' | 'reviewing' | 'mastered' | 'all' | 'custom';

const FILTER_LABEL: Record<FilterTab, string> = {
  difficult: 'Zorlu',
  learning:  'Öğreniliyor',
  reviewing: 'Tekrarda',
  mastered:  'Pekişti',
  all:       'Tümü',
  custom:    'Kendi kelimelerim',
};

const FILTER_ORDER: FilterTab[] = ['difficult', 'learning', 'reviewing', 'mastered', 'all', 'custom'];

const EMPTY_COPY: Record<FilterTab, { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub: string }> = {
  difficult: {
    icon: 'flag-outline',
    title: 'Şu an zorlu kelimen yok.',
    sub: 'Testte yanlış cevapladığın kelimeler burada toplanır.',
  },
  learning: {
    icon: 'book-outline',
    title: 'Öğrenilmekte olan kelime yok.',
    sub: 'Testte doğru cevapladığın yeni kelimeler önce burada görünür; tekrarlar birkaç gün arayla gelir.',
  },
  reviewing: {
    icon: 'repeat-outline',
    title: 'Tekrarda kelime yok.',
    sub: 'Tekrar aralığı bir haftayı geçen kelimeler burada görünür.',
  },
  mastered: {
    icon: 'checkmark-done-outline',
    title: 'Henüz pekişen kelime yok.',
    sub: 'Aralıklı tekrarlarda doğru bildikçe kelimeler buraya gelir. Bu zaman alır; acelesi yok.',
  },
  all: {
    icon: 'library-outline',
    title: 'Henüz kelimeyle tanışmadın.',
    sub: 'Derslerini tamamlayınca kelimeler aşamalarıyla burada görünür.',
  },
  custom: {
    icon: 'create-outline',
    title: 'Henüz kelime eklemedin.',
    sub: 'Aşağıdan kendi kelimelerini ekleyebilirsin.',
  },
};

// ─── Word Card ────────────────────────────────────────────────────────────────

const WordCard: React.FC<{
  word: Word;
  progress?: WordProgress;
  theme: ReturnType<typeof getTheme>;
  now: number;
}> = ({ word, progress, theme, now }) => {
  const [expanded, setExpanded] = useState(false);
  const hasExample = !!word.example;
  const isCustom   = word.source === 'custom';
  const ok  = toneColors(theme, 'success').fg;
  const bad = toneColors(theme, 'error').fg;
  const warn = toneColors(theme, 'warning');

  const content = (
    <>
      {/* Top row */}
      <View style={styles.wordCardTop}>
        <View style={{ flex: 1 }}>
          {/* A single word stays on one line and shrinks instead of breaking
              mid-word ("windo / w", "öğretme / n") at large text sizes; a phrase
              wraps at its spaces as before.  Same rule for the translation. */}
          <Text
            style={[styles.english, { color: theme.text }]}
            numberOfLines={/\s/.test(word.word) ? undefined : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
          >
            {word.word}
          </Text>
          <Text
            style={[styles.turkish, { color: theme.textSecondary }]}
            numberOfLines={/\s/.test(word.translation) ? undefined : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
          >
            {word.translation}
          </Text>
        </View>

        {/* ✓ / ✗ counters — first-attempt quiz answers; hidden for words not yet answered */}
        {isMet(progress) ? (
          <View
            style={styles.statsRow}
            accessible
            accessibilityLabel={`İlk denemede doğru ${quizCorrectCount(progress)}, yanlış ${progress.wrongCount}`}
          >
            <View style={styles.statChip}>
              <Ionicons name="checkmark" size={12} color={ok} />
              <Text style={[styles.statNum, { color: ok }]} maxFontSizeMultiplier={1.4}>{quizCorrectCount(progress)}</Text>
            </View>
            <View style={styles.statChip}>
              <Ionicons name="close" size={12} color={bad} />
              <Text style={[styles.statNum, { color: bad }]} maxFontSizeMultiplier={1.4}>{progress.wrongCount}</Text>
            </View>
          </View>
        ) : null}
      </View>

      {/* Stage badge + recovery pill + expand toggle (only if example exists) */}
      <View style={styles.wordCardFooter}>
        <View style={styles.badgeRow}>
          {isMet(progress) ? <StageBadge stage={masteryOf(progress, now)} theme={theme} /> : null}
          {isCustom ? (
            <View style={[styles.pill, { backgroundColor: theme.primaryLight }]}>
              <Text style={[styles.pillText, { color: theme.primary }]} maxFontSizeMultiplier={1.4}>
                Kendi kelimem
              </Text>
            </View>
          ) : null}
          {progress?.isDifficult === true && (
            <View style={[styles.pill, { backgroundColor: warn.bg }]}>
              <Text style={[styles.pillText, { color: warn.fg }]} maxFontSizeMultiplier={1.4}>
                Toparlanma: {progress.consecutiveCorrect}/3
              </Text>
            </View>
          )}
        </View>
        {hasExample && (
          <View style={styles.expandRow}>
            <Ionicons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={theme.textSecondary}
            />
            <Text style={[styles.expandHint, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.4}>
              {expanded ? 'Gizle' : 'Örnek cümle'}
            </Text>
          </View>
        )}
      </View>

      {expanded && hasExample && (
        <View style={[styles.exampleBox, { backgroundColor: theme.surfaceSecondary }]}>
          <Text style={[styles.exampleText, { color: theme.textSecondary }]}>
            "{word.example}"
          </Text>
        </View>
      )}
    </>
  );

  const cardStyle = [styles.wordCard, { backgroundColor: theme.surface, borderColor: theme.border }];

  if (!hasExample) return <View style={cardStyle}>{content}</View>;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => setExpanded(v => !v)}
      style={cardStyle}
      accessibilityRole="button"
      accessibilityLabel={`${word.word}, ${word.translation}`}
      accessibilityHint={expanded ? 'Örnek cümleyi gizler' : 'Örnek cümleyi gösterir'}
      accessibilityState={{ expanded }}
    >
      {content}
    </TouchableOpacity>
  );
};

// ─── Main Screen ──────────────────────────────────────────────────────────────

export const DifficultWordsScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const now = Date.now();

  // All words met: graded in a quiz at least once (progressStats isMet).
  // Custom words shadow built-in duplicates (same normalized English text).
  const allVocab      = getEffectiveVocab(vocabulary, state.customWords);
  const seenWords     = metWords(allVocab, state.wordProgress);
  const stageGroups   = groupByStage(allVocab, state.wordProgress, now);
  const difficultList = stageGroups.difficult;
  const customList    = state.customWords;

  const wordsFor = (tab: FilterTab): Word[] =>
    tab === 'all'    ? seenWords
    : tab === 'custom' ? customList
    :                    stageGroups[tab];

  const [activeTab, setActiveTab] = useState<FilterTab>(
    () => route?.params?.initialFilter ?? (difficultList.length > 0 ? 'difficult' : 'all'),
  );
  const [legendOpen, setLegendOpen] = useState(false);

  // Home / My Words / Stats can re-open this screen with another filter.
  const requestedFilter: FilterTab | undefined = route?.params?.initialFilter;
  useEffect(() => {
    if (requestedFilter) setActiveTab(requestedFilter);
  }, [requestedFilter]);

  const displayWords = wordsFor(activeTab);

  const isPremium = state.isPremium;

  const handlePractice = () => {
    if (displayWords.length === 0) return;

    // Premium: full word list.  Free: capped at FREE_SESSION_CAP per session.
    const max = isPremium ? displayWords.length : FREE_SESSION_CAP;

    // ── True non-repeating cycle ──────────────────────────────────────────
    //
    // `practiceSeenIds` tracks every word practiced in the current cycle.
    // Words not yet in that set are "unseen" and form the next draw pool.
    // Once the pool is fully exhausted (unseen is empty), the cycle resets
    // automatically and starts over from the full pool.
    //
    // The IDs are intersected with the CURRENT displayWords so that pool
    // changes mid-cycle (words entering/leaving) are handled naturally:
    // newly-difficult words appear immediately; graduated words disappear.
    //
    // practiceSeenIds persists in AppContext (AsyncStorage), so the cycle
    // survives navigation away and app restarts.

    const currentIds   = new Set(displayWords.map(w => w.id));
    // Only count "seen" IDs that are still part of the active pool
    const seenInPool   = new Set(state.practiceSeenIds.filter(id => currentIds.has(id)));

    const unseenWords  = displayWords.filter(w => !seenInPool.has(w.id));
    const cycleExhausted = unseenWords.length === 0;

    // If exhausted, reset and use the full pool; otherwise use what's left
    const drawPool  = cycleExhausted ? displayWords : unseenWords;
    const batchSize = Math.min(max, drawPool.length);
    const batch     = [...drawPool].sort(() => Math.random() - 0.5).slice(0, batchSize);
    const batchIds  = batch.map(w => w.id);

    // Update the seen set: reset on cycle exhaustion, otherwise accumulate
    const newSeenIds = cycleExhausted
      ? batchIds
      : [...seenInPool, ...batchIds];

    dispatch({ type: 'SET_PRACTICE_SEEN_IDS', ids: newSeenIds });
    dispatch({ type: 'SET_SESSION_WORDS', words: batch });
    // Practice: no daily right, not saved, no streak bonus (A1 / A10).  From
    // the "Zorlu" filter it is a Zorlu Kelimeler session: no ad (adFreeSession).
    navigation.navigate('Flashcard', { kind: 'practice', focus: activeTab === 'difficult' ? 'difficult' : undefined });
  };

  const practiceCount = isPremium ? displayWords.length : Math.min(displayWords.length, FREE_SESSION_CAP);

  const legend = (
    <View style={[styles.legend, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <TouchableOpacity
        onPress={() => setLegendOpen(v => !v)}
        style={styles.legendToggle}
        accessibilityRole="button"
        accessibilityLabel="Aşamalar ne demek?"
        accessibilityState={{ expanded: legendOpen }}
      >
        <Ionicons name="help-circle-outline" size={20} color={theme.primary} />
        {/* Disclosure chrome, capped: uncapped it broke mid-word ("Aşamala / r") on an SE;
            the explanations it opens keep full Dynamic Type. */}
        <Text style={[styles.legendTitle, { color: theme.text }]} maxFontSizeMultiplier={1.5}>Aşamalar ne demek?</Text>
        <Ionicons name={legendOpen ? 'chevron-up' : 'chevron-down'} size={18} color={theme.textSecondary} />
      </TouchableOpacity>
      {legendOpen && (
        <View style={styles.legendBody}>
          {STAGE_ORDER.map(stage => (
            <View key={stage} style={styles.legendItem}>
              <StageBadge stage={stage} theme={theme} />
              <Text style={[styles.legendHint, { color: theme.textSecondary }]}>{STAGE_META[stage].hint}</Text>
            </View>
          ))}
          <Text style={[styles.legendNote, { color: theme.textSecondary }]}>
            Testteki çoktan seçmeli sorular tanıma ve hatırlama alıştırmasıdır; serbest konuşma ölçümü değildir.
          </Text>
        </View>
      )}
    </View>
  );

  const empty = EMPTY_COPY[activeTab];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title="Kelime Havuzu"
        subtitle={
          seenWords.length > 0
            ? `${seenWords.length} kelimeyle tanıştın · ${difficultList.length} zorlu`
            : 'Henüz kelimeyle tanışmadın'
        }
        theme={theme}
        onBack={() => navigation.goBack()}
        right={
          // Adding a word is a list-level action: it lives in the header (as
          // in iOS lists), so the footer keeps one primary action.  A visible
          // label like Kelimelerim's "Ekle" (A8): the bare "+" was hard to find.
          <Button
            title="Ekle"
            size="sm"
            variant="secondary"
            theme={theme}
            onPress={() => navigation.navigate('AddWord')}
            accessibilityLabel="Kelime ekle"
            icon={<Ionicons name="add" size={20} color={theme.primary} />}
          />
        }
      />

      {/* Filter chips */}
      <View style={styles.chipBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipBar}
        >
          {FILTER_ORDER.map(tab => {
            const selected = activeTab === tab;
            const count = wordsFor(tab).length;
            return (
              <TouchableOpacity
                key={tab}
                onPress={() => setActiveTab(tab)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${FILTER_LABEL[tab]}, ${count} kelime`}
                accessibilityState={{ selected }}
                style={[
                  styles.chip,
                  selected
                    ? { backgroundColor: theme.primaryFill, borderColor: theme.primaryFill }
                    : { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                {selected && <Ionicons name="checkmark" size={14} color={theme.onPrimary} />}
                <Text
                  style={[styles.chipLabel, { color: selected ? theme.onPrimary : theme.text }]}
                  maxFontSizeMultiplier={1.3}
                >
                  {FILTER_LABEL[tab]}
                </Text>
                <Text
                  style={[styles.chipCount, { color: selected ? theme.onPrimary : theme.textSecondary }]}
                  maxFontSizeMultiplier={1.3}
                >
                  {count}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Content area */}
      <FlatList
        data={displayWords}
        keyExtractor={item => item.id.toString()}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        style={styles.flatList}
        ListHeaderComponent={legend}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name={empty.icon} size={40} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text style={[styles.emptyTitle, { color: theme.text }]} accessibilityRole="header">
              {empty.title}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>{empty.sub}</Text>
          </View>
        }
        renderItem={({ item }) => (
          <WordCard
            word={item}
            progress={state.wordProgress[item.id]}
            theme={theme}
            now={now}
          />
        )}
      />

      {/* Footer — always visible.  Its labels are capped like the flashcard
          footer: uncapped, this sticky bar took a quarter of an SE screen. */}
      <View style={[styles.footer, { backgroundColor: theme.background, borderTopColor: theme.border }]}>
        {displayWords.length > 0 && (
          <Button
            title={
              activeTab === 'difficult'
                ? `Zorlu kelimeleri çalış (${practiceCount})`
                : `Pratik Yap (${practiceCount})`
            }
            onPress={handlePractice}
            theme={theme}
            size="lg"
            maxFontSizeMultiplier={1.5}
            style={{ width: '100%' }}
            icon={<MaterialCommunityIcons name="dumbbell" size={20} color={theme.onPrimary} />}
          />
        )}
        {activeTab === 'difficult' && difficultList.length > 0 && (
          <Button
            title="Zorlu kelimelerle cümle kur"
            variant="ghost"
            onPress={() => navigation.navigate('SentenceBuilder', { wordIds: difficultList.map(w => w.id) })}
            theme={theme}
            size="sm"
            maxFontSizeMultiplier={1.5}
            icon={<MaterialCommunityIcons name="pencil-outline" size={18} color={theme.primary} />}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },

  /* Filter chips */
  chipBarWrap: { paddingBottom: spacing.sm },
  chipBar: {
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouch,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipLabel: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  chipCount: {
    fontSize: 13,
    fontFamily: 'Inter_700Bold',
  },

  /* List */
  flatList: { flex: 1 },
  list: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },

  /* Legend */
  legend: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.xs,
  },
  legendToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouch,
    paddingHorizontal: spacing.md,
  },
  legendTitle: {
    ...typography.bodyBold,
    flex: 1,
  },
  legendBody: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  legendItem: { gap: spacing.xs },
  legendHint: {
    ...typography.caption,
    lineHeight: 19,
  },
  legendNote: {
    ...typography.caption,
    lineHeight: 19,
    fontStyle: 'italic',
  },

  /* Word Card */
  wordCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
  },
  wordCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.xs,
  },
  english: {
    ...typography.h4,
    fontFamily: 'Inter_700Bold',
  },
  turkish: {
    fontSize: 15,
    fontWeight: '600',
    marginTop: 2,
    fontFamily: 'Inter_600SemiBold',
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'center',
    marginRight: spacing.xs,
  },
  statChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  statNum: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
  },
  wordCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    flexShrink: 1,
  },
  expandRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  pillText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  expandHint: {
    fontSize: 12,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },
  exampleBox: {
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  exampleText: {
    fontSize: 13,
    fontStyle: 'italic',
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
  },

  /* Footer */
  footer: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  /* Empty states */
  emptyState: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.h4,
    textAlign: 'center',
  },
  emptySub: {
    ...typography.body,
    textAlign: 'center',
    lineHeight: 22,
  },
});
