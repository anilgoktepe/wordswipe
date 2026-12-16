/**
 * Add or edit one of the user's own words (WordSwipe Global, Phase 1).
 *
 * The user writes the word, its meaning and an optional example sentence.
 * No automatic translation, dictionary or AI fills them in (decision
 * 2026-12-15); services/translationService is kept but no longer called here.
 *
 * Edit mode (`wordId`): UPDATE_CUSTOM_WORD keeps the word's id, date and
 * learning progress.  New words record the language of their meaning — the
 * current meaning language (Phase 2); an edited word keeps its own.  It is
 * never translated or swapped later.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  SafeAreaView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '../components/ScreenHeader';
import { Button } from '../components/Button';
import { useApp } from '../context/AppContext';
import { Word } from '../data/vocabulary';
import { getTheme, spacing, radius, typography, minTouch } from '../utils/theme';
import { normalizeWordKey } from '../services/vocabularyService';
import { getUiLang, t } from '../i18n/strings';
import { LANGUAGE_NAMES, wordMeaningLang } from '../i18n/languages';
import { useVocabulary } from '../hooks/useVocabulary';

interface Props {
  navigation: any;
  route?: { params?: { wordId?: number } };
}

export const AddWordScreen: React.FC<Props> = ({ navigation, route }) => {
  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);

  const editId = route?.params?.wordId;
  const editing = editId !== undefined ? state.customWords.find(w => w.id === editId) : undefined;

  const [wordEn, setWordEn] = useState(editing?.word ?? '');
  const [meaning, setMeaning] = useState(editing?.translation ?? '');
  const [example, setExample] = useState(editing?.example ?? '');

  // The meaning's language: an edited word keeps its own; a new one takes
  // the current setting.  Untagged words are Turkish; a damaged tag is shown
  // as Turkish here but stays as it is on the word.
  const { meaningLang } = useVocabulary();
  const wordLang = editing ? (wordMeaningLang(editing) ?? 'tr') : (meaningLang ?? 'tr');
  const langName = LANGUAGE_NAMES[getUiLang()][wordLang];

  const handleSave = () => {
    const trimmedEn = wordEn.trim();
    const trimmedMeaning = meaning.trim();

    if (!trimmedEn) {
      Alert.alert(t('addWord.missing'), t('addWord.missingEn'));
      return;
    }
    if (!trimmedMeaning) {
      Alert.alert(t('addWord.missing'), t('addWord.missingMeaning', { lang: langName }));
      return;
    }

    const normalizedEn = normalizeWordKey(trimmedEn);
    // Turkish casing: "I" → "ı", "İ" → "i" (plain toLowerCase gets both wrong).
    // Explicit, like quizGenerator: no dependence on the engine's locale data.
    // Other languages keep the meaning as typed: German nouns are capitalised.
    const normalizedMeaning = wordLang === 'tr'
      ? trimmedMeaning.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()
      : trimmedMeaning;

    // Per meaning language: "house" with a Turkish and with a Spanish meaning
    // are two words that never meet in one session.
    const duplicate = state.customWords.some(
      w => w.id !== editId && (wordMeaningLang(w) ?? 'tr') === wordLang && normalizeWordKey(w.word) === normalizedEn,
    );
    if (duplicate) {
      Alert.alert(t('addWord.duplicate'), t('addWord.duplicateBody', { word: normalizedEn }));
      return;
    }

    if (editId !== undefined) {
      if (!editing) {
        // Deleted meanwhile (another screen): nothing to update.
        Alert.alert(t('addWord.gone'));
        navigation.goBack();
        return;
      }
      dispatch({
        type: 'UPDATE_CUSTOM_WORD',
        wordId: editId,
        word: normalizedEn,
        translation: normalizedMeaning,
        example: example.trim(),
      });
      navigation.goBack();
      return;
    }

    const now = Date.now();
    const newWord: Word = {
      id:          now,
      word:        normalizedEn,
      translation: normalizedMeaning,
      example:     example.trim(),
      level:       'medium',
      source:      'custom',
      addedAt:     now,
      meaningLang: wordLang,
    };

    dispatch({ type: 'ADD_CUSTOM_WORD', word: newWord });
    navigation.goBack();
  };

  const inputStyle = [styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }];

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScreenHeader
          title={editing ? t('addWord.editTitle') : t('addWord.title')}
          theme={theme}
          onBack={() => navigation.goBack()}
          right={
            // Always above the keyboard (an iOS navigation-bar save): on small
            // screens and at large text the bottom Kaydet sits under the
            // keyboard while typing.  Same handler — validation included.
            <Button
              title={t('addWord.save')}
              size="sm"
              variant="secondary"
              theme={theme}
              onPress={handleSave}
              maxFontSizeMultiplier={1.5}
            />
          }
        />

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <Text style={[styles.hint, { color: theme.textSecondary }]}>{t('addWord.hint')}</Text>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.text }]}>{t('addWord.en')}</Text>
            <TextInput
              style={inputStyle}
              keyboardAppearance={state.darkMode ? 'dark' : 'light'}
              placeholder={t('addWord.enPlaceholder')}
              placeholderTextColor={theme.textTertiary}
              value={wordEn}
              onChangeText={setWordEn}
              autoCapitalize="none"
              autoCorrect={false}
              // Off explicitly: an underlined word is selected on tap (iOS).
              spellCheck={false}
              returnKeyType="next"
              maxLength={60}
              autoFocus={!editing}
              accessibilityLabel={t('addWord.en')}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.text }]}>{t('addWord.meaning', { lang: langName })}</Text>
            <TextInput
              style={inputStyle}
              keyboardAppearance={state.darkMode ? 'dark' : 'light'}
              placeholder={wordLang === 'tr' ? t('addWord.meaningPlaceholder') : undefined}
              placeholderTextColor={theme.textTertiary}
              value={meaning}
              onChangeText={setMeaning}
              autoCapitalize="none"
              autoCorrect={false}
              // Off explicitly: iOS underlined the Turkish meaning and a tap
              // selected all of it, so one typed letter replaced the meaning.
              spellCheck={false}
              returnKeyType="next"
              maxLength={80}
              accessibilityLabel={t('addWord.meaning', { lang: langName })}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.text }]}>{t('addWord.example')}</Text>
            <TextInput
              style={[inputStyle, styles.multiline]}
              keyboardAppearance={state.darkMode ? 'dark' : 'light'}
              placeholder={t('addWord.examplePlaceholder')}
              placeholderTextColor={theme.textTertiary}
              value={example}
              onChangeText={setExample}
              multiline
              maxLength={200}
              // Return closes the keyboard so Kaydet is in view (no new lines
              // in a one-sentence example).
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              accessibilityLabel={t('addWord.example')}
            />
          </View>

          <Button
            title={t('addWord.save')}
            onPress={handleSave}
            theme={theme}
            size="lg"
            style={{ marginTop: spacing.sm }}
            icon={<Ionicons name="checkmark-circle" size={20} color={theme.onPrimary} />}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  hint: { ...typography.body, lineHeight: 22 },
  fieldGroup: { gap: spacing.xs },
  label: { ...typography.label, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    minHeight: minTouch + 4,
    fontSize: 16,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
});
