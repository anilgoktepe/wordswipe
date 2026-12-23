import React, { useState } from 'react';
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
import * as Speech from 'expo-speech';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/Button';
import { getTheme, spacing, radius, typography, minTouch } from '../utils/theme';
import { QUIZ_SIZE, pickCustomSession } from '../utils/practiceQuiz';
import { MIN_PAIRS } from '../games/wordmatch/engine';
import { getUiLang, t, tn } from '../i18n/strings';
import { LANGUAGE_NAMES, langBadge, wordMeaningLang, type MeaningLang } from '../i18n/languages';
import { useVocabulary } from '../hooks/useVocabulary';
import { customWordsIn } from '../utils/meaningVocab';
import { useTextWidths, useRevealAfterMeasure } from '../hooks/useTextWidths';
import { rowFits, MY_WORDS_BUTTON_CHROME, FIXED_COPY_MAX_SCALE } from '../utils/textFit';

interface Props {
  navigation: any;
}

function WordCard({
  word,
  sessionLang,
  theme,
  onDelete,
  onEdit,
}: {
  word: Word;
  sessionLang: MeaningLang | null;
  theme: ReturnType<typeof getTheme>;
  onDelete: () => void;
  onEdit: () => void;
}) {
  // No level badge: a personal word's level is a default the user never
  // chose, so "Orta" on every word said nothing true (Phase 1.1).
  // A language tag only on words outside the current meaning language: they
  // are listed, but not used in sessions.
  const lang = wordMeaningLang(word);
  const otherLang = lang !== sessionLang;
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleRow}>
          {/* A one-word label keeps one line and fits its card; a phrase wraps
              between words.  Capped at 2x (Phase 3C.1: "xenop/hobia" at AXXXL). */}
          <Text
            maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE}
            numberOfLines={/\s/.test(word.word.trim()) ? undefined : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            style={[styles.wordEn, { color: theme.text }]}
          >
            {word.word}
          </Text>
          {otherLang ? (
            <View
              style={[styles.langTag, { backgroundColor: theme.surfaceSecondary }]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={t('myWords.langA11y', { lang: lang ? LANGUAGE_NAMES[getUiLang()][lang] : t('myWords.langUnknown') })}
            >
              <Text style={[styles.langTagText, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.6}>
                {lang ? langBadge(lang) : '?'}
              </Text>
            </View>
          ) : null}
        </View>
        {/* May wrap below a phrase too wide to share the row (cardHeader flexWrap);
            a single word instead fits its row by shrinking (above). */}
        <View style={styles.cardActions}>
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
            accessibilityLabel={t('myWords.deleteA11y', { word: word.word })}
          >
            <Ionicons name="trash-outline" size={20} color={theme.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <Text
        maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE}
        numberOfLines={/\s/.test(word.translation.trim()) ? undefined : 1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        style={[styles.wordTr, { color: theme.textSecondary }]}
      >
        {word.translation}
      </Text>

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

  // Every word is listed; sessions use only `sorted`, the words whose meaning
  // is in the current meaning language (Phase 2) — never a mix.
  const listed = [...state.customWords].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  const { meaningLang } = useVocabulary();
  const sorted = customWordsIn(listed, meaningLang);
  const langName = meaningLang ? LANGUAGE_NAMES[getUiLang()][meaningLang] : '';
  // A free session holds QUIZ_SIZE words (a session length, not a quota; no
  // daily limit since 2026-12-15).  Premium takes them all.
  const sessionCap = isPremium ? sorted.length : Math.min(sorted.length, QUIZ_SIZE);
  // Free sessions walk the whole collection (Phase 1.1): least recently
  // started words first, and the rotation moves on when a session starts.
  const sessionWords = () => {
    const picked = pickCustomSession(sorted, state.customRotation, sessionCap);
    dispatch({ type: 'MARK_CUSTOM_PRACTICED', wordIds: picked.map(w => w.id) });
    return picked;
  };

  // The three practice buttons share a row only when each measured label fits
  // a third of it on one line; otherwise one per row ("Kartla/r" broke on an
  // iPhone SE at the default text size, and a longer translation can too).
  const playLabels = [t('myWords.flashcard'), t('myWords.quiz'), t('myWords.match')];
  const playWidths = useTextWidths(playLabels, styles.playLabelMeasure, { whole: true });
  const [playRowWidth, setPlayRowWidth] = useState(0);
  const measuredPlay = playWidths.measured(playLabels);
  const playReady = measuredPlay !== null && playRowWidth > 0;
  const playVisible = useRevealAfterMeasure(playReady, playLabels.join('|'), sorted.length > 0);
  const playInRow = playReady && rowFits(measuredPlay!, playRowWidth, playLabels.length, spacing.sm, MY_WORDS_BUTTON_CHROME);
  const playBtnStyle = playInRow ? styles.playBtn : styles.playBtnStacked;

  const handleStartCustomSession = () => {
    dispatch({ type: 'SET_SESSION_WORDS', words: sessionWords() });
    navigation.navigate('Quiz', { source: 'myWords' });
  };

  // Cards of your own words: a practice deck (not saved as a lesson).
  const handleCustomCards = () => {
    dispatch({ type: 'SET_SESSION_WORDS', words: sessionWords() });
    navigation.navigate('Flashcard', { kind: 'practice' });
  };

  const handleCustomMatch = () => navigation.navigate('WordMatch', { source: 'mine' });

  const handleDelete = (word: Word) => {
    Alert.alert(
      t('myWords.deleteTitle'),
      t('myWords.deleteBody', { word: word.word }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('myWords.delete'),
          style: 'destructive',
          onPress: () => dispatch({ type: 'DELETE_CUSTOM_WORD', wordId: word.id }),
        },
      ],
    );
  };

  // Word Pool and Difficult Words are no longer modes (WordSwipe Global,
  // 2026-12-15): the DifficultWords screen stays registered, with no entry here.
  const listHeader = listed.length > 0 ? (
    <View>
      <Text style={[styles.playTitle, { color: theme.text }]} accessibilityRole="header" maxFontSizeMultiplier={1.6}>
        {t('myWords.play')}
      </Text>
      {sorted.length === 0 ? (
        <Text style={[styles.count, { color: theme.textSecondary }]}>
          {t('myWords.noneInLang', { lang: langName })}
        </Text>
      ) : (
        <View
          style={[styles.playRow, { opacity: playVisible ? 1 : 0 }]}
          // Restyling mounted buttons from stacked to the row basis kept them
          // at full width on device; a fresh row lays out like a first mount.
          key={playInRow ? 'row' : 'stack'}
          onLayout={e => setPlayRowWidth(e.nativeEvent.layout.width)}
        >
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
      )}
      {sorted.length > 0 && sorted.length < listed.length ? (
        <Text style={[styles.count, { color: theme.textSecondary }]}>
          {t('myWords.otherLang', { lang: langName })}
        </Text>
      ) : null}
      {sorted.length > 0 && sorted.length < MIN_PAIRS ? (
        <Text style={[styles.count, { color: theme.textSecondary }]}>
          {t('myWords.needMore', { n: MIN_PAIRS })}
        </Text>
      ) : null}
      <Text style={[styles.count, { color: theme.textSecondary }]}>
        {tn('myWords.listCount', listed.length)}
      </Text>
    </View>
  ) : null;

  const listEmpty = (
    <View style={styles.empty}>
      <Ionicons name="bookmark-outline" size={48} color={theme.textTertiary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.emptyTitle, { color: theme.text }]}>{t('myWords.emptyTitle')}</Text>
      <Text maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE} style={[styles.emptyDesc, { color: theme.textSecondary }]}>
        {t('myWords.emptyDesc1')}{'\n'}
        {t('myWords.emptyDesc2')}
      </Text>
      <Button
        title={t('myWords.addFirst')}
        onPress={() => navigation.navigate('AddWord')}
        theme={theme}
        size="lg"
        maxFontSizeMultiplier={FIXED_COPY_MAX_SCALE}
        icon={<Ionicons name="add-circle-outline" size={20} color={theme.onPrimary} />}
      />
    </View>
  );

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title={t('feature.myWords.title')}
        theme={theme}
        right={
          <Button
            title={t('myWords.add')}
            size="sm"
            theme={theme}
            onPress={() => navigation.navigate('AddWord')}
            accessibilityLabel={t('myWords.addA11y')}
            maxFontSizeMultiplier={1.5}
            icon={<Ionicons name="add" size={20} color={theme.onPrimary} />}
          />
        }
      />
      <FlatList
        data={listed}
        keyExtractor={w => String(w.id)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        renderItem={({ item }) => (
          <WordCard
            word={item}
            sessionLang={meaningLang}
            theme={theme}
            onDelete={() => handleDelete(item)}
            onEdit={() => navigation.navigate('AddWord', { wordId: item.id })}
          />
        )}
      />
      {playWidths.measurer}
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
    flexWrap: 'wrap',
  },
  // Sized by its content (not flex: 1), so a phrase too wide to share the
  // row with the icons may send them to the next line.
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: '100%',
  },
  cardActions: { flexDirection: 'row', marginLeft: 'auto' },
  wordEn: { ...typography.h3, fontWeight: '700' },
  langTag: { paddingHorizontal: spacing.xs + 2, paddingVertical: 2, borderRadius: radius.full },
  langTagText: { ...typography.caption, fontWeight: '700' },
  wordTr: { ...typography.body, fontWeight: '500' },
  example: { ...typography.caption, fontStyle: 'italic', lineHeight: 18 },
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
  // The label of an outline md Button (components/Button.tsx), for measuring.
  playLabelMeasure: { fontSize: 16, fontWeight: '600', letterSpacing: 0.1, fontFamily: 'Inter_600SemiBold' },
});
