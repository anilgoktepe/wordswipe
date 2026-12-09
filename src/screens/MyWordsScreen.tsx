import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  FlatList,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { getLocalWords, getEffectiveVocab } from '../services/vocabularyService';
import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/Button';
import { StageBadge, STAGE_ORDER, STAGE_META } from '../components/StageBadge';
import { getTheme, spacing, radius, typography, minTouch, toneColors, type Tone } from '../utils/theme';
import { FREE_SESSION_CAP } from '../utils/monetization';
import { groupByStage } from '../utils/reviewQueue';
import { countMet } from '../utils/progressStats';

interface Props {
  navigation: any;
}

const vocabulary = getLocalWords();

const LEVEL_BADGE: Record<string, { label: string; tone: Tone }> = {
  easy:   { label: 'Kolay',  tone: 'success' },
  medium: { label: 'Orta',   tone: 'warning' },
  hard:   { label: 'Zor',    tone: 'error' },
};

function WordCard({
  word,
  theme,
  onDelete,
}: {
  word: Word;
  theme: ReturnType<typeof getTheme>;
  onDelete: () => void;
}) {
  const badge = LEVEL_BADGE[word.level] ?? LEVEL_BADGE.medium;
  const { fg, bg } = toneColors(theme, badge.tone);

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleRow}>
          <Text style={[styles.wordEn, { color: theme.text }]}>{word.word}</Text>
          <View style={[styles.badge, { backgroundColor: bg }]}>
            <Text style={[styles.badgeText, { color: fg }]} maxFontSizeMultiplier={1.4}>{badge.label}</Text>
          </View>
        </View>
        <TouchableOpacity
          onPress={onDelete}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={`${word.word} kelimesini sil`}
        >
          <Ionicons name="trash-outline" size={20} color={theme.textSecondary} />
        </TouchableOpacity>
      </View>

      <Text style={[styles.wordTr, { color: theme.textSecondary }]}>{word.translation}</Text>

      {word.example ? (
        <Text style={[styles.example, { color: theme.textSecondary }]} numberOfLines={2}>
          "{word.example}"
        </Text>
      ) : null}

    </View>
  );
}

export const MyWordsScreen: React.FC<Props> = ({ navigation }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const isPremium = state.isPremium;

  const sorted = [...state.customWords].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  const sessionCap = isPremium ? sorted.length : Math.min(sorted.length, FREE_SESSION_CAP);

  const handleStartCustomSession = () => {
    const words = sorted.slice(0, sessionCap);
    dispatch({ type: 'SET_SESSION_WORDS', words });
    navigation.navigate('Quiz', { exitTarget: 'myWords', source: 'myWords' });
  };

  const handleDelete = (word: Word) => {
    Alert.alert(
      'Kelimeyi sil',
      `"${word.word}" kelimesini listenden kaldırmak istiyor musun?`,
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Sil',
          style: 'destructive',
          onPress: () => dispatch({ type: 'DELETE_CUSTOM_WORD', wordId: word.id }),
        },
      ],
    );
  };

  const effectiveVocab = getEffectiveVocab(vocabulary, state.customWords);
  const stageGroups = groupByStage(effectiveVocab, state.wordProgress, Date.now());
  const metCount = countMet(effectiveVocab, state.wordProgress);
  const difficultCount = stageGroups.difficult.length;

  const library = (
    <View style={styles.libraryWrap}>
      <TouchableOpacity
        onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'all' })}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={
          metCount > 0
            ? `Kelime Havuzu, ${metCount} kelime, ${STAGE_ORDER.filter(st => stageGroups[st].length > 0)
                .map(st => `${STAGE_META[st].label} ${stageGroups[st].length}`).join(', ')}`
            : 'Kelime Havuzu, henüz kelime yok'
        }
        accessibilityHint="Tüm kelimelerini aşamalarına göre listeler"
        style={[styles.libraryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
      >
        <View style={styles.libraryTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.libraryTitle, { color: theme.text }]}>Kelime Havuzu</Text>
            <Text style={[styles.librarySub, { color: theme.textSecondary }]}>
              {metCount > 0
                ? `${metCount} kelimeyle tanıştın`
                : 'Derslerde gördüğün kelimeler aşamalarıyla burada toplanır.'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
        </View>
        {metCount > 0 ? (
          <View style={styles.stageRow}>
            {STAGE_ORDER.filter(st => stageGroups[st].length > 0).map(st => (
              <View key={st} style={styles.stageItem}>
                <StageBadge stage={st} theme={theme} />
                <Text style={[styles.stageCount, { color: theme.text }]}>{stageGroups[st].length}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </TouchableOpacity>
      {difficultCount > 0 ? (
        <Button
          title={`Zorlu: ${difficultCount}`}
          variant="outline"
          size="sm"
          theme={theme}
          onPress={() => navigation.navigate('DifficultWords', { initialFilter: 'difficult' })}
          accessibilityLabel={`Zorlu kelimeler, ${difficultCount}`}
          style={styles.difficultShortcut}
          icon={<Ionicons name="flag-outline" size={16} color={theme.primary} />}
        />
      ) : null}
    </View>
  );

  const listHeader = (
    <View>
      {library}
      {sorted.length > 0 ? (
        <>
          <Text style={[styles.count, { color: theme.textSecondary }]}>
            {sorted.length} kendi kelimen · En yeni en üstte
          </Text>
          <Button
            title={`Kelimelerimi Test Et ${
              !isPremium && sorted.length > FREE_SESSION_CAP
                ? `(${FREE_SESSION_CAP}/${sorted.length})`
                : `(${sorted.length})`
            }`}
            onPress={handleStartCustomSession}
            theme={theme}
            size="lg"
            style={styles.practiceBtn}
            icon={<Ionicons name="play-circle-outline" size={20} color={theme.onPrimary} />}
          />
        </>
      ) : null}
    </View>
  );

  const listEmpty = (
    <View style={styles.empty}>
      <Ionicons name="bookmark-outline" size={48} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <Text style={[styles.emptyTitle, { color: theme.text }]}>Henüz kelime eklemedin</Text>
      <Text style={[styles.emptyDesc, { color: theme.textSecondary }]}>
        Dışarıda karşılaştığın İngilizce kelimeleri buraya ekle.{'\n'}
        Öğrenme akışında otomatik olarak karşına çıkarız.
      </Text>
      <Button
        title="İlk kelimeni ekle"
        onPress={() => navigation.navigate('AddWord')}
        theme={theme}
        size="lg"
        icon={<Ionicons name="add-circle-outline" size={20} color={theme.onPrimary} />}
      />
    </View>
  );

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title="Kelimelerim"
        theme={theme}
        right={
          <Button
            title="Ekle"
            size="sm"
            theme={theme}
            onPress={() => navigation.navigate('AddWord')}
            accessibilityLabel="Kelime ekle"
            icon={<Ionicons name="add" size={20} color={theme.onPrimary} />}
          />
        }
      />
      <FlatList
        data={sorted}
        keyExtractor={w => String(w.id)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        renderItem={({ item }) => (
          <WordCard
            word={item}
            theme={theme}
            onDelete={() => handleDelete(item)}
          />
        )}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  libraryWrap: { gap: spacing.sm },
  libraryCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
    minHeight: minTouch,
  },
  libraryTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  libraryTitle: { ...typography.bodyBold },
  librarySub: { ...typography.caption },
  stageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stageItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stageCount: { ...typography.bodyBold, fontSize: 14 },
  difficultShortcut: { alignSelf: 'flex-start' },
  count: {
    ...typography.caption,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    gap: spacing.md,
    paddingBottom: spacing.xl * 3,
  },
  card: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
    flex: 1,
  },
  wordEn: { ...typography.h3, fontWeight: '700' },
  wordTr: { ...typography.body, fontWeight: '500' },
  example: { ...typography.caption, fontStyle: 'italic', lineHeight: 18 },
  badge: {
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 11, fontWeight: '700' },
  deleteBtn: {
    minWidth: minTouch,
    minHeight: minTouch,
    marginTop: -spacing.sm,
    marginRight: -spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.md,
  },
  emptyTitle: { ...typography.h3, fontWeight: '700', textAlign: 'center' },
  emptyDesc: { ...typography.body, textAlign: 'center', lineHeight: 22 },
  practiceBtn: {
    marginBottom: spacing.sm,
  },
});
