import React, { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  Linking,
  Platform,
  TextInput,
  AccessibilityState,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp, Level, persistableState } from '../context/AppContext';
import { getEffectiveVocab } from '../services/vocabularyService';
import { useVocabulary } from '../hooks/useVocabulary';
import { countKnownCorrect } from '../utils/progressStats';
import { getTheme, spacing, radius, typography, minTouch, iconSize, type ThemePreference } from '../utils/theme';
import { snapshotThen, listSnapshots, readSnapshot, describeSnapshot, type SnapshotInfo } from '../utils/progressSnapshot';
import { restoreSubscriptions, restoreResultMessage } from '../services/subscriptionService';
import { privacyEntry } from '../utils/adPolicy';
import { AD_MODE } from '../config/adConfig';
import { clearEnrichmentCache } from '../services/wordEnrichment';
import { pickChallengeWord, buildChallengeContent } from '../services/curiosityNotification';
import { requestReminderPermission } from '../services/streakNotification';
import { REMINDER_HOURS } from '../utils/reminderPlan';
import { ALL_LESSON_SIZES, FREE_SESSION_CAP, premiumLessonSizesText } from '../utils/monetization';
import { PremiumGateModal } from '../components/MonetizationModals';
import { ScreenHeader } from '../components/ScreenHeader';
import { Notice } from '../components/Notice';
import { APP_STORE_REVIEW_URL, MANAGE_SUBSCRIPTIONS_URL, PRIVACY_POLICY_URL } from '../config/legalLinks';
import { adConsent, usePrivacyOptionsRequired } from '../services/adConsent';
import { offeredMeaningLangs } from '../content/registry';
import { UI_LANGS, ENDONYMS, LANGUAGE_NAMES, langLabel, type UiLang } from '../i18n/languages';
import { deviceUiLang } from '../i18n/device';
import { getUiLang, t, tUpper } from '../i18n/strings';

const levelLabels: Record<Level, string> = {
  // \u2060 (word joiner) after the hyphen: at large text sizes the CEFR range
  // wrapped as "C1-" / "C2)" (A7).  The joiner itself is invisible.
  easy: 'Başlangıç (A1-\u2060A2)',
  medium: 'Orta (B1-\u2060B2)',
  hard: 'İleri (C1-\u2060C2)',
};

const themeLabels: Record<ThemePreference, string> = {
  system: 'Sistem',
  light: 'Açık',
  dark: 'Koyu',
};

const formatSavedAt = (ms: number) =>
  new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

type AppTheme = ReturnType<typeof getTheme>;

/** Maps a difficulty level to a vector icon (used in the level picker and setting row). */
function LevelIcon({ levelKey, color, size = iconSize.md }: { levelKey: Level; color: string; size?: number }) {
  if (levelKey === 'easy')   return <MaterialCommunityIcons name="sprout" size={size} color={color} />;
  if (levelKey === 'medium') return <MaterialCommunityIcons name="rocket" size={size} color={color} />;
  return <MaterialCommunityIcons name="fire" size={size} color={color} />;
}

interface Props {
  navigation: any;
}

/** An inset-grouped section: header label above, rows on one rounded surface. */
const SettingsGroup: React.FC<{ title: string; theme: AppTheme; children: React.ReactNode }> = ({
  title,
  theme,
  children,
}) => (
  <View style={styles.group}>
    <Text style={[styles.sectionTitle, { color: theme.textSecondary }]} accessibilityRole="header">
      {title}
    </Text>
    <View style={[styles.groupBody, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {children}
    </View>
  </View>
);

const Divider: React.FC<{ theme: AppTheme; inset?: number }> = ({ theme, inset = 60 }) => (
  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.border, marginLeft: inset }} />
);

const SettingRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  theme: AppTheme;
  danger?: boolean;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
}> = ({ icon, title, subtitle, onPress, rightElement, theme, danger, accessibilityHint, accessibilityState }) => {
  const content = (
    <>
      <View
        style={[styles.rowIcon, { backgroundColor: danger ? theme.incorrectLight : theme.primaryLight }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {icon}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: danger ? theme.incorrect : theme.text }]}>
          {title}
        </Text>
        {subtitle && (
          <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
            {subtitle}
          </Text>
        )}
      </View>
      {rightElement ? (
        rightElement
      ) : onPress ? (
        <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
      ) : null}
    </>
  );

  if (!onPress) return <View style={styles.row}>{content}</View>;

  // An explicit label: on iOS a touchable without one reads its children,
  // icon glyphs included.
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      style={styles.row}
    >
      {content}
    </TouchableOpacity>
  );
};

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { state, dispatch } = useApp();
  const { vocabulary, meaningLang } = useVocabulary();
  // Google UMP: where consent rules apply (e.g. EEA/UK), the user must be
  // able to change their ad privacy choices at any time.
  const adPrivacyOptionsRequired = usePrivacyOptionsRequired();
  // Elsewhere (e.g. Turkey) the row opens iOS Settings, where the Tracking toggle lives.
  const privacyRow = privacyEntry({ mode: AD_MODE, isPremium: state.isPremium, privacyOptionsRequired: adPrivacyOptionsRequired });
  const theme = getTheme(state.darkMode);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [snapshots, setSnapshots] = useState<SnapshotInfo[]>([]);
  const [isRestoringPurchases, setIsRestoringPurchases] = useState(false);
  const [showLevelPicker, setShowLevelPicker] = useState(false);
  const [showSizePicker, setShowSizePicker] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [premiumModal, setPremiumModal] = useState({ visible: false, featureTitle: '', featureDescription: '' });
  const [testNotifStatus, setTestNotifStatus] = useState<'idle' | 'sent' | 'unsupported' | 'denied'>('idle');
  const [showReminderTimes, setShowReminderTimes] = useState(false);
  const [showUiLangPicker, setShowUiLangPicker] = useState(false);
  const [showMeaningLangPicker, setShowMeaningLangPicker] = useState(false);

  // Languages (Phase 2).  A UI language change remounts the screens
  // (AppNavigator) and this one opens again where it was.  A meaning
  // language change translates nothing and moves no progress; a paused
  // lesson keeps its own language.
  const ui = getUiLang();
  const deviceUi = deviceUiLang();
  const uiLangOptions: (UiLang | null)[] = [null, ...UI_LANGS];
  const uiLangText = (lang: UiLang | null) =>
    lang === null ? t('settings.uiLang.device', { lang: ENDONYMS[deviceUi] }) : ENDONYMS[lang];
  const offeredMeanings = offeredMeaningLangs();
  const pinnedLang = state.activeLesson && state.activeLesson.meaningLang !== meaningLang
    ? state.activeLesson.meaningLang : null;

  const isPremium = state.isPremium;
  const reminder = state.reminder;
  const hhmm = (hour: number, minute = 0) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  // §5: turning the reminder on asks for the permission here when iOS still
  // can; after an earlier "Don't Allow" it points to the system settings.
  const handleReminderToggle = async (on: boolean) => {
    if (!on) {
      dispatch({ type: 'SET_REMINDER', patch: { enabled: false, prompted: true } });
      setShowReminderTimes(false);
      return;
    }
    const permission = await requestReminderPermission();
    if (permission === 'granted') {
      dispatch({ type: 'SET_REMINDER', patch: { enabled: true, prompted: true } });
      return;
    }
    dispatch({ type: 'SET_REMINDER', patch: { prompted: true } });
    if (permission === 'denied') {
      Alert.alert(
        'Bildirimler kapalı',
        "Hatırlatma için iPhone Ayarları'nda WordSwipe bildirimlerine izin verebilirsin.",
        [{ text: 'Tamam', style: 'cancel' }, { text: 'Ayarları Aç', onPress: () => { Linking.openSettings().catch(() => {}); } }],
      );
    } else {
      Alert.alert('Bildirim kullanılamıyor', 'Bu cihazda hatırlatma kurulamadı.', [{ text: 'Tamam' }]);
    }
  };
  const lessonSize = state.lessonSize ?? 20;

  const handleTestNotification = async () => {
    // Build notification content (shared between web and native)
    const challengeWord = pickChallengeWord(state);
    let title: string;
    let body: string;
    if (challengeWord) {
      const content = buildChallengeContent(challengeWord);
      title = content.title;
      body  = content.body;
    } else {
      title = 'WordSwipe';
      body  = "Do you know what 'reluctant' means?";
    }

    // ── Web path: use browser Notification API ─────────────────────────────
    if (Platform.OS === 'web') {
      if (!('Notification' in window)) {
        setTestNotifStatus('unsupported');
        setTimeout(() => setTestNotifStatus('idle'), 3000);
        return;
      }

      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }

      if (permission !== 'granted') {
        setTestNotifStatus('denied');
        setTimeout(() => setTestNotifStatus('idle'), 3000);
        return;
      }

      new Notification(title, { body, icon: '/favicon.ico' });
      setTestNotifStatus('sent');
      setTimeout(() => setTestNotifStatus('idle'), 4000);
      return;
    }

    // ── Native path: use expo-notifications ────────────────────────────────
    try {
      const Notif = await import('expo-notifications');

      // Request permission if not already granted
      let { status } = await Notif.getPermissionsAsync();
      if (status !== 'granted') {
        const result = await Notif.requestPermissionsAsync();
        status = result.status;
      }
      if (status !== 'granted') {
        Alert.alert(
          'İzin Gerekli',
          'Bildirim göndermek için lütfen ayarlardan bildirim iznini etkinleştirin.',
          [{ text: 'Tamam' }],
        );
        return;
      }

      // Fire after 3 seconds so the user has time to read the confirmation
      await Notif.scheduleNotificationAsync({
        content: { title, body, sound: true },
        trigger: {
          type:    Notif.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 3,
          repeats: false,
        },
      });

      setTestNotifStatus('sent');
      setTimeout(() => setTestNotifStatus('idle'), 4000);
    } catch (_) {
      Alert.alert('Hata', 'Bildirim gönderilemedi.', [{ text: 'Tamam' }]);
    }
  };

  const handleChangeLevel = (level: Level) => {
    dispatch({ type: 'SET_LEVEL', level });
    setShowLevelPicker(false);
  };

  const refreshSnapshot = useCallback(() => {
    listSnapshots(AsyncStorage).then(setSnapshots);
  }, []);

  useEffect(() => {
    refreshSnapshot();
    return navigation?.addListener?.('focus', refreshSnapshot);
  }, [navigation, refreshSnapshot]);

  // The lists below follow RESET_PROGRESS in context/AppContext.tsx.
  const handleReset = () => {
    Alert.alert(
      'İlerlemeyi Sıfırla',
      'Silinir: XP, seri, kelime ilerlemen (doğru bildiğin kelimeler dahil), çalıştığın kartların kaydı, istatistikler ve yarım kalan ders. Ders boyutu ve ilk kullanım ipuçları da baştan başlar.\n\n' +
        'Kalır: eklediğin kelimeler, adın, seviyen, tema ve hatırlatma ayarın, Premium aboneliğin ve Eşleştir kayıtların (tamamladığın tur sayısı).\n\n' +
        'Sıfırlamadan önce ilerlemenin bir kopyası kaydedilir; Ayarlar\'daki "Kopyaya Dön" ile geri dönebilirsin.\n\n' +
        'Yalnızca seviyeni değiştirmek istiyorsan Seviye ayarını kullan.',
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Sıfırla',
          style: 'destructive',
          onPress: async () => {
            const ok = await snapshotThen(AsyncStorage, persistableState(state), Date.now(), () => {
              dispatch({ type: 'RESET_PROGRESS' });
            });
            if (!ok) {
              Alert.alert('Sıfırlanmadı', 'İlerlemenin kopyası kaydedilemedi, bu yüzden hiçbir şey silinmedi. Lütfen tekrar dene.', [{ text: 'Tamam' }]);
              return;
            }
            clearEnrichmentCache(); // also wipe optional API cache
            // Settings is pushed over Main: reset to a single Main instead of
            // stacking a second one. Level is kept (see the alert).
            navigation?.reset?.({ index: 0, routes: [{ name: 'Main' }] });
          },
        },
      ]
    );
  };

  const handleRestoreCopy = (snap: SnapshotInfo) => {
    const copyXp = snap.xp !== null ? ` (${snap.xp} XP)` : '';
    const why = snap.origin === 'restore' ? 'geri yüklemeden önce' : 'sıfırlamadan önce';
    Alert.alert(
      'Kopyaya Dön',
      `${formatSavedAt(snap.savedAt)} tarihinde, ${why} kaydedilen ilerleme${copyXp} geri yüklenir.\n\n` +
        `Şu anki ilerlemen (${state.xp} XP) bu kopyayla değiştirilir. Değiştirilmeden önce onun da bir kopyası kaydedilir.\n\n` +
        'Eklediğin kelimeler, adın, seviyen ve ayarların değişmez.',
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Geri Yükle',
          onPress: async () => {
            const saved = await readSnapshot(AsyncStorage, snap.key);
            if (!saved) {
              Alert.alert('Geri yüklenemedi', 'Kopya okunamadı. İlerlemen değişmedi.', [{ text: 'Tamam' }]);
              refreshSnapshot();
              return;
            }
            const ok = await snapshotThen(AsyncStorage, persistableState(state), Date.now(), () => {
              dispatch({ type: 'RESTORE_PROGRESS', state: saved });
            }, 'restore');
            refreshSnapshot();
            Alert.alert(
              ok ? 'Geri yüklendi' : 'Geri yüklenemedi',
              ok ? 'İlerlemen kopyadan geri yüklendi.' : 'Şu anki ilerlemenin kopyası kaydedilemedi, bu yüzden hiçbir şey değişmedi.',
              [{ text: 'Tamam' }],
            );
          },
        },
      ]
    );
  };

  const handleRestorePurchases = async () => {
    if (isRestoringPurchases) return;
    setIsRestoringPurchases(true);
    try {
      // SET_PREMIUM is dispatched by the app-level callback with the answer.
      Alert.alert('Satın Alımları Geri Yükle', restoreResultMessage(await restoreSubscriptions()), [{ text: 'Tamam' }]);
    } finally {
      setIsRestoringPurchases(false);
    }
  };

  const saveName = () => {
    dispatch({ type: 'SET_PROFILE_NAME', name: nameInput });
    setEditingName(false);
  };

  const knownCorrectCount = countKnownCorrect(getEffectiveVocab(vocabulary, state.customWords), state.wordProgress);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        {/* Pushed from Profile (WordSwipe Global): back chevron. */}
        <ScreenHeader title="Ayarlar" theme={theme} onBack={() => navigation.goBack()} />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* Profile Summary */}
          <View style={[styles.profileCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View
              style={[styles.avatar, { backgroundColor: theme.primaryLight }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Ionicons name="person" size={28} color={theme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              {editingName ? (
                <View style={styles.nameEditRow}>
                  <TextInput
                    style={[styles.nameInput, { color: theme.text, borderColor: theme.border }]}
                    keyboardAppearance={state.darkMode ? 'dark' : 'light'}
                    value={nameInput}
                    onChangeText={setNameInput}
                    autoFocus
                    maxLength={30}
                    placeholder="Adını gir"
                    placeholderTextColor={theme.textTertiary}
                    returnKeyType="done"
                    accessibilityLabel="Adın"
                    onSubmitEditing={saveName}
                  />
                  <TouchableOpacity
                    onPress={saveName}
                    style={styles.iconBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Adı kaydet"
                  >
                    <Ionicons name="checkmark-circle" size={26} color={theme.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setEditingName(false)}
                    style={styles.iconBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Düzenlemeyi iptal et"
                  >
                    <Ionicons name="close-circle-outline" size={26} color={theme.textTertiary} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.nameRow}
                  onPress={() => {
                    setNameInput(state.profileName);
                    setEditingName(true);
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${state.profileName || 'Kelime Öğrencisi'}, adını düzenle`}
                >
                  <Text style={[styles.profileTitle, { color: theme.text }]}>
                    {state.profileName || 'Kelime Öğrencisi'}
                  </Text>
                  <Ionicons name="pencil-outline" size={16} color={theme.textTertiary} style={{ marginLeft: 6 }} />
                </TouchableOpacity>
              )}
              <Text style={[styles.profileSub, { color: theme.textSecondary }]}>
                {state.xp} XP · {state.streak} gün serisi · {knownCorrectCount} doğru bildiğin kelime
              </Text>
            </View>
          </View>

          <SettingsGroup title={tUpper('settings.language')} theme={theme}>
            <SettingRow
              icon={<Ionicons name="language-outline" size={iconSize.md} color={theme.primary} />}
              title={t('settings.uiLang')}
              subtitle={uiLangText(state.uiLang)}
              onPress={() => setShowUiLangPicker(!showUiLangPicker)}
              accessibilityState={{ expanded: showUiLangPicker }}
              theme={theme}
            />
            {showUiLangPicker && (
              <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.uiLang')}>
                {uiLangOptions.map(lang => {
                  const isSelected = state.uiLang === lang;
                  return (
                    <React.Fragment key={lang ?? 'device'}>
                      <Divider theme={theme} />
                      <TouchableOpacity
                        onPress={() => {
                          setShowUiLangPicker(false);
                          dispatch({ type: 'SET_UI_LANG', lang });
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel={uiLangText(lang)}
                        accessibilityState={{ selected: isSelected, checked: isSelected }}
                        style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                      >
                        <Text style={[styles.optionText, { color: isSelected ? theme.primary : theme.text }]}>
                          {uiLangText(lang)}
                        </Text>
                        {isSelected && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </View>
            )}

            <Divider theme={theme} />

            <SettingRow
              icon={<MaterialCommunityIcons name="translate" size={iconSize.md} color={theme.primary} />}
              title={t('settings.meaningLang')}
              subtitle={meaningLang ? langLabel(meaningLang, ui) : undefined}
              onPress={() => setShowMeaningLangPicker(!showMeaningLangPicker)}
              accessibilityHint={t('settings.meaningLang.hint')}
              accessibilityState={{ expanded: showMeaningLangPicker }}
              theme={theme}
            />
            {showMeaningLangPicker && (
              <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.meaningLang')}>
                {offeredMeanings.map(lang => {
                  const isSelected = meaningLang === lang;
                  return (
                    <React.Fragment key={lang}>
                      <Divider theme={theme} />
                      <TouchableOpacity
                        onPress={() => {
                          dispatch({ type: 'SET_MEANING_LANG', lang });
                          setShowMeaningLangPicker(false);
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel={langLabel(lang, ui)}
                        accessibilityState={{ selected: isSelected, checked: isSelected }}
                        style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                      >
                        <Text style={[styles.optionText, { color: isSelected ? theme.primary : theme.text }]}>
                          {langLabel(lang, ui)}
                        </Text>
                        {isSelected && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
                <Divider theme={theme} />
                <Text style={[styles.optionNote, { color: theme.textSecondary }]}>
                  {t('settings.meaningLang.hint')} {t('settings.meaningLang.more')}
                </Text>
              </View>
            )}
          </SettingsGroup>
          {pinnedLang && (
            <Notice
              tone="info"
              message={t('settings.meaningLang.pinned', { lang: LANGUAGE_NAMES[ui][pinnedLang] })}
              theme={theme}
              style={styles.notice}
            />
          )}

          <SettingsGroup title="ÖĞRENME" theme={theme}>
            {/* Level */}
            <SettingRow
              icon={state.level
                ? <LevelIcon levelKey={state.level} color={theme.primary} />
                : <MaterialCommunityIcons name="target" size={iconSize.md} color={theme.primary} />
              }
              title="Seviye"
              subtitle={state.level ? levelLabels[state.level] : 'Seçilmedi'}
              onPress={() => setShowLevelPicker(!showLevelPicker)}
              accessibilityState={{ expanded: showLevelPicker }}
              theme={theme}
            />

            {/* Level Picker */}
            {showLevelPicker && (
              <View accessibilityRole="radiogroup" accessibilityLabel="Seviye seç">
                {(['easy', 'medium', 'hard'] as Level[]).map(lvl => {
                  const isSelected = state.level === lvl;
                  return (
                    <React.Fragment key={lvl}>
                      <Divider theme={theme} />
                      <TouchableOpacity
                        onPress={() => handleChangeLevel(lvl)}
                        accessibilityRole="radio"
                        accessibilityLabel={levelLabels[lvl]}
                        accessibilityState={{ selected: isSelected, checked: isSelected }}
                        style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                      >
                        <View style={styles.optionIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                          <LevelIcon levelKey={lvl} color={theme.primary} />
                        </View>
                        <Text style={[styles.optionText, { color: isSelected ? theme.primary : theme.text }]}>
                          {levelLabels[lvl]}
                        </Text>
                        {isSelected && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </View>
            )}

            <Divider theme={theme} />

            {/* Session size (lessons and the difficult-word quiz) */}
            <SettingRow
              icon={<MaterialCommunityIcons name="cards-outline" size={iconSize.md} color={theme.primary} />}
              title="Ders Boyutu"
              subtitle={`${isPremium ? lessonSize : FREE_SESSION_CAP} kelime`}
              onPress={() => setShowSizePicker(!showSizePicker)}
              accessibilityState={{ expanded: showSizePicker }}
              theme={theme}
            />

            {/* Size Picker */}
            {showSizePicker && (
              <View accessibilityRole="radiogroup" accessibilityLabel="Ders boyutu">
                {(ALL_LESSON_SIZES as number[]).map(size => {
                  const isLocked = !isPremium && size > FREE_SESSION_CAP;
                  const isSelected = isPremium
                    ? lessonSize === size
                    : size === FREE_SESSION_CAP;
                  return (
                    <React.Fragment key={size}>
                      <Divider theme={theme} />
                      <TouchableOpacity
                        onPress={() => {
                          if (isLocked) {
                            setPremiumModal({
                              visible: true,
                              featureTitle: 'Daha Uzun Dersler',
                              featureDescription: `${premiumLessonSizesText()} kelimelik dersler Premium ile açılır.`,
                            });
                            return;
                          }
                          dispatch({ type: 'SET_LESSON_SIZE', size });
                          setShowSizePicker(false);
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel={isLocked ? `${size} kelime, Premium ile açılır` : `${size} kelime`}
                        accessibilityState={{ selected: isSelected, checked: isSelected }}
                        style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                      >
                        <Text style={[styles.optionText, { color: isLocked ? theme.textSecondary : isSelected ? theme.primary : theme.text }]}>
                          {size} kelime
                        </Text>
                        {isLocked && (
                          <View style={styles.lockTag}>
                            <Ionicons name="lock-closed" size={14} color={theme.textSecondary} />
                            <Text style={[styles.lockText, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.3}>
                              Premium
                            </Text>
                          </View>
                        )}
                        {isSelected && !isLocked && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </View>
            )}
          </SettingsGroup>

          <SettingsGroup title="GÖRÜNÜM" theme={theme}>
            <SettingRow
              icon={<MaterialCommunityIcons name="moon-waning-crescent" size={iconSize.md} color={theme.primary} />}
              title="Tema"
              subtitle={themeLabels[state.themePreference]}
              onPress={() => setShowThemePicker(!showThemePicker)}
              accessibilityState={{ expanded: showThemePicker }}
              theme={theme}
            />
            {showThemePicker && (
              <View accessibilityRole="radiogroup" accessibilityLabel="Tema seç">
                {(['system', 'light', 'dark'] as ThemePreference[]).map(pref => {
                  const isSelected = state.themePreference === pref;
                  return (
                    <React.Fragment key={pref}>
                      <Divider theme={theme} />
                      <TouchableOpacity
                        onPress={() => {
                          dispatch({ type: 'SET_THEME_PREFERENCE', preference: pref });
                          setShowThemePicker(false);
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel={pref === 'system' ? 'Sistem, cihazın görünüm ayarını izler' : themeLabels[pref]}
                        accessibilityState={{ selected: isSelected, checked: isSelected }}
                        style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                      >
                        <Text style={[styles.optionText, { color: isSelected ? theme.primary : theme.text }]}>
                          {themeLabels[pref]}
                        </Text>
                        {isSelected && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </View>
            )}
          </SettingsGroup>

          <SettingsGroup title="BİLDİRİMLER" theme={theme}>
            {Platform.OS !== 'web' && (
              <>
                <SettingRow
                  icon={<Ionicons name="alarm-outline" size={iconSize.md} color={theme.primary} />}
                  title="Günlük hatırlatma"
                  subtitle={reminder.enabled
                    ? `Her gün ${hhmm(reminder.hour, reminder.minute)} · o gün çalıştıysan gelmez`
                    : 'Kapalı'}
                  theme={theme}
                  rightElement={
                    <Switch
                      value={reminder.enabled}
                      onValueChange={handleReminderToggle}
                      trackColor={{ false: theme.border, true: theme.primaryFill }}
                      thumbColor={theme.onPrimary}
                      ios_backgroundColor={theme.border}
                      accessibilityRole="switch"
                      accessibilityLabel="Günlük hatırlatma"
                      accessibilityHint="Günde en fazla bir hatırlatma; o gün çalıştıysan gelmez"
                      accessibilityState={{ checked: reminder.enabled }}
                    />
                  }
                />
                {reminder.enabled && (
                  <>
                    <Divider theme={theme} />
                    <SettingRow
                      icon={<Ionicons name="time-outline" size={iconSize.md} color={theme.primary} />}
                      title="Hatırlatma saati"
                      subtitle={hhmm(reminder.hour, reminder.minute)}
                      onPress={() => setShowReminderTimes(!showReminderTimes)}
                      accessibilityState={{ expanded: showReminderTimes }}
                      theme={theme}
                    />
                    {showReminderTimes && (
                      <View accessibilityRole="radiogroup" accessibilityLabel="Hatırlatma saati">
                        {REMINDER_HOURS.map(hour => {
                          const isSelected = reminder.hour === hour && reminder.minute === 0;
                          return (
                            <React.Fragment key={hour}>
                              <Divider theme={theme} />
                              <TouchableOpacity
                                onPress={() => {
                                  dispatch({ type: 'SET_REMINDER', patch: { hour, minute: 0 } });
                                  setShowReminderTimes(false);
                                }}
                                accessibilityRole="radio"
                                accessibilityLabel={hhmm(hour)}
                                accessibilityState={{ selected: isSelected, checked: isSelected }}
                                style={[styles.option, isSelected && { backgroundColor: theme.primaryLight }]}
                              >
                                <Text style={[styles.optionText, { color: isSelected ? theme.primary : theme.text }]}>
                                  {hhmm(hour)}
                                </Text>
                                {isSelected && <Ionicons name="checkmark" size={20} color={theme.primary} />}
                              </TouchableOpacity>
                            </React.Fragment>
                          );
                        })}
                      </View>
                    )}
                  </>
                )}
                <Divider theme={theme} />
              </>
            )}
            <SettingRow
              icon={<Ionicons name="notifications-outline" size={iconSize.md} color={theme.primary} />}
              title="Test Bildirimi"
              subtitle="3 saniye sonra örnek bir bildirim gönderir. İzin verilmemişse önce izin ister."
              onPress={handleTestNotification}
              theme={theme}
            />
          </SettingsGroup>
          {testNotifStatus === 'sent' && (
            <Notice tone="success" message="Test bildirimi gönderildi." theme={theme} style={styles.notice} />
          )}
          {testNotifStatus === 'unsupported' && (
            <Notice tone="error" message="Tarayıcın bildirimleri desteklemiyor." theme={theme} style={styles.notice} />
          )}
          {testNotifStatus === 'denied' && (
            <Notice
              tone="error"
              message="Bildirim izni reddedildi. Tarayıcı ayarlarından izin verin."
              theme={theme}
              style={styles.notice}
            />
          )}

          <SettingsGroup title="HAKKINDA" theme={theme}>
            <SettingRow
              icon={<Ionicons name="star-outline" size={iconSize.md} color={theme.primary} />}
              title="Uygulamayı Değerlendir"
              subtitle="App Store'da yorum bırak"
              onPress={() => {
                const url = Platform.OS === 'ios'
                  ? APP_STORE_REVIEW_URL
                  : 'https://play.google.com/store/apps/details?id=com.wordswipe.app';
                Linking.openURL(url).catch(() => {});
              }}
              theme={theme}
            />
            <Divider theme={theme} />
            <SettingRow
              icon={<MaterialCommunityIcons name="email-outline" size={iconSize.md} color={theme.primary} />}
              title="Geri Bildirim Gönder"
              subtitle="Görüşlerini paylaş"
              onPress={() => Linking.openURL('mailto:support@wordswipe.app').catch(() => {})}
              theme={theme}
            />
            {privacyRow && (
              <>
                <Divider theme={theme} />
                <SettingRow
                  icon={<Ionicons name="shield-checkmark-outline" size={iconSize.md} color={theme.primary} />}
                  title="Gizlilik Tercihleri"
                  subtitle={privacyRow === 'ump-form'
                    ? 'Reklam izinlerini değiştir'
                    : Platform.OS === 'ios' ? "iPhone Ayarları'nda WordSwipe izinlerini açar" : 'Uygulama ayarlarını açar'}
                  onPress={() => {
                    if (privacyRow === 'ump-form') void adConsent.showPrivacyOptions();
                    else Linking.openSettings().catch(() => {});
                  }}
                  theme={theme}
                />
              </>
            )}
            <Divider theme={theme} />
            <SettingRow
              icon={<Ionicons name="document-text-outline" size={iconSize.md} color={theme.primary} />}
              title="Gizlilik Politikası"
              onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
              theme={theme}
            />
          </SettingsGroup>

          <SettingsGroup title="ABONELİK" theme={theme}>
            {isPremium ? (
              <SettingRow
                icon={<Ionicons name="card-outline" size={iconSize.md} color={theme.primary} />}
                title="Aboneliği Yönet"
                subtitle="App Store'da açılır"
                onPress={() => Linking.openURL(MANAGE_SUBSCRIPTIONS_URL).catch(() => {})}
                theme={theme}
              />
            ) : (
              <SettingRow
                icon={<Ionicons name="sparkles-outline" size={iconSize.md} color={theme.primary} />}
                title="WordSwipe Premium"
                subtitle="Planları gör"
                onPress={() => navigation.navigate('Premium')}
                theme={theme}
              />
            )}
            <Divider theme={theme} />
            <SettingRow
              icon={<Ionicons name="refresh-outline" size={iconSize.md} color={theme.primary} />}
              title="Satın Alımları Geri Yükle"
              subtitle={isRestoringPurchases ? 'Kontrol ediliyor…' : undefined}
              onPress={handleRestorePurchases}
              accessibilityState={{ busy: isRestoringPurchases }}
              theme={theme}
            />
          </SettingsGroup>

          <SettingsGroup title="VERİ" theme={theme}>
            {snapshots.map(snap => {
              const label = describeSnapshot(snap, formatSavedAt(snap.savedAt));
              return (
                <React.Fragment key={snap.key}>
                  <SettingRow
                    icon={<MaterialCommunityIcons name="backup-restore" size={iconSize.md} color={theme.primary} />}
                    title={label.title}
                    subtitle={label.subtitle}
                    onPress={() => handleRestoreCopy(snap)}
                    accessibilityHint="Geri yüklemeden önce onay ister"
                    theme={theme}
                  />
                  <Divider theme={theme} />
                </React.Fragment>
              );
            })}
            <SettingRow
              icon={<MaterialCommunityIcons name="delete-outline" size={iconSize.md} color={theme.incorrect} />}
              title="İlerlemeyi Sıfırla"
              subtitle="XP, seri ve kelime ilerlemen silinir"
              onPress={handleReset}
              accessibilityHint="Silmeden önce onay ister"
              theme={theme}
              danger
            />
          </SettingsGroup>

          {/* App Info */}
          <View style={styles.infoFooter} accessible>
            <Text style={[styles.infoTitle, { color: theme.text }]}>WordSwipe</Text>
            <Text style={[styles.infoVersion, { color: theme.textSecondary }]}>
              Versiyon 1.0.0
            </Text>
            <Text style={[styles.infoDesc, { color: theme.textSecondary }]}>
              {vocabulary.length} kelime · 3 seviye · Sevgiyle yapıldı
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>

      <PremiumGateModal
        visible={premiumModal.visible}
        featureTitle={premiumModal.featureTitle}
        featureDescription={premiumModal.featureDescription}
        theme={theme}
        onClose={() => setPremiumModal(m => ({ ...m, visible: false }))}
        onUpgrade={() => {
          setPremiumModal(m => ({ ...m, visible: false }));
          navigation.navigate('Premium');
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
    flexGrow: 1,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileTitle: {
    ...typography.h4,
    fontFamily: 'Inter_700Bold',
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTouch,
  },
  nameEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flex: 1,
  },
  nameInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'Inter_700Bold',
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  iconBtn: {
    minWidth: minTouch,
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileSub: {
    ...typography.caption,
    marginTop: 2,
  },
  group: {
    marginTop: spacing.lg,
  },
  sectionTitle: {
    ...typography.label,
    marginBottom: spacing.sm,
    paddingLeft: spacing.md,
  },
  groupBody: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    ...typography.bodyBold,
  },
  rowSub: {
    ...typography.caption,
    marginTop: 2,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: 60,
    paddingRight: spacing.md,
    paddingVertical: 10,
  },
  optionIcon: {
    marginRight: spacing.sm,
  },
  optionText: {
    ...typography.body,
    flex: 1,
  },
  optionNote: {
    ...typography.caption,
    paddingLeft: 60,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
  },
  lockTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  lockText: {
    ...typography.caption,
  },
  notice: {
    marginTop: spacing.sm,
  },
  infoFooter: {
    alignItems: 'center',
    marginTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  infoTitle: {
    ...typography.bodyBold,
    fontFamily: 'Inter_700Bold',
  },
  infoVersion: {
    ...typography.caption,
    marginTop: 2,
  },
  infoDesc: {
    ...typography.caption,
    marginTop: 2,
  },
});
