/**
 * Choosing the meaning language (Phase 2): the radio list the first-run
 * onboarding uses, and the gate that asks again when the saved choice is
 * missing or its pack is no longer offered.  Only offered languages are
 * listed, by their own name (langLabel) — text, never a flag.
 */

import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './Button';
import { useApp } from '../context/AppContext';
import { offeredMeaningLangs } from '../content/registry';
import { effectiveMeaningLang } from '../utils/meaningVocab';
import { langLabel, meaningLangFromDevice, type MeaningLang } from '../i18n/languages';
import { deviceLangs } from '../i18n/device';
import { getUiLang, t } from '../i18n/strings';
import { Theme, getTheme, elevation, radius, spacing, typography } from '../utils/theme';

/** The first-run suggestion: the saved choice, else the device's language, else the only offered one. */
export function suggestedMeaningLang(saved: MeaningLang | null): MeaningLang | null {
  const offered = offeredMeaningLangs();
  return effectiveMeaningLang(saved)
    ?? meaningLangFromDevice(deviceLangs(), offered)
    ?? (offered.length === 1 ? offered[0] : null);
}

export const MeaningLangPicker: React.FC<{
  value: MeaningLang | null;
  onChange: (lang: MeaningLang) => void;
  theme: Theme;
}> = ({ value, onChange, theme }) => {
  const ui = getUiLang();
  const offered = offeredMeaningLangs();
  // One language: shown clearly, nothing to choose.
  if (offered.length === 1) {
    return (
      <Text style={[styles.current, { color: theme.text }]}>
        {t('meaningLang.current', { lang: langLabel(offered[0], ui) })}
      </Text>
    );
  }
  return (
    <View style={styles.group}>
      <Text style={[styles.question, { color: theme.text }]}>{t('meaningLang.pick')}</Text>
      <View
        style={[styles.list, { backgroundColor: theme.surface, borderColor: theme.border }]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('settings.meaningLang')}
      >
        {offered.map((lang, i) => {
          const chosen = value === lang;
          const label = langLabel(lang, ui);
          return (
            <TouchableOpacity
              key={lang}
              onPress={() => onChange(lang)}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ selected: chosen, checked: chosen }}
              style={[
                styles.option,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
                chosen && { backgroundColor: theme.primaryLight },
              ]}
            >
              <Text style={[styles.optionText, { color: chosen ? theme.primary : theme.text }]}>{label}</Text>
              {chosen ? <Ionicons name="checkmark" size={20} color={theme.primary} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

/**
 * Asks for a meaning language after onboarding when there is none to use:
 * a save with a damaged code, or a pack that is no longer offered.  No
 * session can start without one, so it stays until the user picks.
 */
export const MeaningLangGate: React.FC = () => {
  const { state, dispatch, isLoaded } = useApp();
  const theme = getTheme(state.darkMode);
  const needed = isLoaded && !!state.level && effectiveMeaningLang(state.meaningLang) === null
    && offeredMeaningLangs().length > 0;
  const [picked, setPicked] = useState<MeaningLang | null>(null);
  if (!needed) return null;
  const value = picked ?? suggestedMeaningLang(null);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <View style={[styles.card, { backgroundColor: theme.card }, elevation(theme, 'lg')]}>
          <ScrollView contentContainerStyle={styles.cardBody}>
            <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">{t('meaningLang.gateTitle')}</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>{t('meaningLang.gateBody')}</Text>
            <MeaningLangPicker value={value} onChange={setPicked} theme={theme} />
            <Button
              title={t('meaningLang.continue')}
              onPress={() => { if (value) dispatch({ type: 'SET_MEANING_LANG', lang: value }); }}
              disabled={!value}
              theme={theme}
              size="lg"
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  current: { ...typography.bodyBold },
  question: { ...typography.bodyBold },
  list: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  optionText: { ...typography.body, flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  card: { width: '100%', maxHeight: '90%', borderRadius: radius.xl },
  cardBody: { padding: spacing.xl, gap: spacing.md },
  title: { ...typography.h3 },
  body: { ...typography.body },
});
