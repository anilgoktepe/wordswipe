import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  FlatList,
  TouchableOpacity,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/Button';
import { getTheme, spacing, radius, typography, minTouch, toneColors, type Tone } from '../utils/theme';
import { QUIZ_SIZE } from '../utils/practiceQuiz';
import { MIN_PAIRS } from '../games/wordmatch/engine';
import { t } from '../i18n/strings';

// Same threshold as Home: from here the practice buttons stack, one per row.
const COMPACT_FONT_SCALE = 1.35;

interface Props {
  navigation: any;
}

const LEVEL_BADGE: Record<string, { label: string; tone: Tone }> = {
  easy:   { label: 'Kolay',  tone: 'success' },
  medium: { label: 'Orta',   tone: 'warning' },
  hard:   { label: 'Zor',    tone: 'error' },
};

function WordCard({
  word,
  theme,
  onDelete,
  onEdit,
}: {
  word: Word;
  theme: ReturnType<typeof getTheme>;
  onDelete: () => void;
  onEdit: () => void;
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
          onPress={() => {
            Speech.stop();
            Speech.speak(word.word, { language: 'en-US', rate: 0.85 });
          }}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={t('myWords.listen', { word: word.word })}
        >
          <Ionicons name="volume-medium-outline" size={20} color={theme.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onEdit}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={t('myWords.editA11y', { word: word.word })}
        >
          <Ionicons name="create-outline" size={20} color={theme.textSecondary} />
        </TouchableOpacity>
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
  const { fontScale } = useWindowDimensions();
  const playBtnStyle = fontScale >= COMPACT_FONT_SCALE ? styles.playBtnStacked : styles.playBtn;
  const theme = getTheme(state.darkMode);
  const isPremium = state.isPremium;

  const sorted = [...state.customWords].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  // A free session holds QUIZ_SIZE words (a session length, not a quota; no
  // daily limit since 2026-12-15).  Premium takes them all.
  const sessionCap = isPremium ? sorted.length : Math.min(sorted.length, QUIZ_SIZE);
  const sessionWords = () => sorted.slice(0, sessionCap);

  const handleStartCustomSession = () => {
    dispatch({ type: 'SET_SESSION_WORDS', words: sessionWords() });
    navigation.navigate('Quiz', { exitTarget: 'myWords', source: 'myWords' });
  };

  // Cards of your own words: a practice deck (not saved as a lesson).
  const handleCustomCards = () => {
    dispatch({ type: 'SET_SESSION_WORDS', words: sessionWords() });
    navigation.navigate('Flashcard', { kind: 'practice' });
  };

  const handleCustomMatch = () => navigation.navigate('WordMatch', { source: 'mine' });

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

  // Word Pool and Difficult Words are no longer modes (WordSwipe Global,
  // 2026-12-15): the DifficultWords screen stays registered, with no entry here.
  const listHeader = sorted.length > 0 ? (
    <View>
      <Text style={[styles.playTitle, { color: theme.text }]} accessibilityRole="header" maxFontSizeMultiplier={1.6}>
        {t('myWords.play')}
      </Text>
      <View style={styles.playRow}>
        <Button
          title={t('myWords.flashcard')}
          onPress={handleCustomCards}
          theme={theme}
          variant="outline"
          style={playBtnStyle}
          icon={<Ionicons name="albums-outline" size={18} color={theme.primary} />}
        />
        <Button
          title={t('myWords.quiz')}
          onPress={handleStartCustomSession}
          theme={theme}
          variant="outline"
          style={playBtnStyle}
          icon={<Ionicons name="help-circle-outline" size={18} color={theme.primary} />}
        />
        <Button
          title={t('myWords.match')}
          onPress={handleCustomMatch}
          theme={theme}
          variant="outline"
          style={playBtnStyle}
          icon={<Ionicons name="git-compare-outline" size={18} color={theme.primary} />}
        />
      </View>
      {sorted.length < MIN_PAIRS ? (
        <Text style={[styles.count, { color: theme.textSecondary }]}>
          {t('myWords.needMore', { n: MIN_PAIRS })}
        </Text>
      ) : null}
      <Text style={[styles.count, { color: theme.textSecondary }]}>
        {sorted.length} kendi kelimen · En yeni en üstte
      </Text>
    </View>
  ) : null;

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
            maxFontSizeMultiplier={1.5}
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
            onEdit={() => navigation.navigate('AddWord', { wordId: item.id })}
          />
        )}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  playTitle: { ...typography.bodyBold, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  playRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  playBtn: { flexGrow: 1, flexBasis: 96 },
  playBtnStacked: { flexBasis: '100%' },
});
