/**
 * Home (WordSwipe Global, Phase 1 — decision 2026-12-15).
 *
 * Order: brand header → real streak / XP / met words + last seven days →
 * the four features (Kartlar, Quiz, Eşleştir, Kelimelerim) → a quiet Premium
 * link.  No daily lesson limit, no ad-funded bonus, no goal ring, no sales
 * banner: every feature starts in at most two taps.
 *
 * Out of the UX but kept in code (do not delete): Word Hunt, Sentence Builder,
 * DifficultWords as a mode, the goal ring (components/GoalRing,
 * utils/goalFeedback) and the daily allowance (utils/dailyAllowance).
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Animated,
  Alert,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { WeekStrip } from '../components/WeekStrip';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useLessonStart } from '../hooks/useLessonStart';
import { progressVocab } from '../utils/meaningVocab';
import { useVocabulary } from '../hooks/useVocabulary';
import { countStudied } from '../utils/progressStats';
import { pickPracticeWords } from '../utils/practiceQuiz';
import { Theme, getTheme, spacing, radius, typography, minTouch, motion, elevation } from '../utils/theme';
import { FREE_SESSION_CAP } from '../utils/monetization';
import { premiumPromptsAllowed } from '../utils/dailyAllowance';
import { t, tUpper } from '../i18n/strings';

/** The quiz needs four different answer options. */
const MIN_QUIZ_WORDS = 4;
// At these text sizes the feature grid drops to one column.
const COMPACT_FONT_SCALE = 1.35;

type FamilyKey = keyof Theme['family'];
type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type HomeTab = 'home' | 'myWords' | 'profile';

interface Props {
  navigation: any;
  /** Switches the bottom tab (TabNavigator); My Words is a tab, not a route. */
  onSelectTab?: (tab: HomeTab) => void;
}

/** One feature card in its concept family colour. */
const FeatureCard: React.FC<{
  family: FamilyKey;
  icon: IconName;
  title: string;
  subtitle: string;
  badge?: string;
  onPress: () => void;
  theme: Theme;
  reduceMotion: boolean;
}> = ({ family, icon, title, subtitle, badge, onPress, theme, reduceMotion }) => {
  const f = theme.family[family];
  const label = [title, badge, subtitle].filter(Boolean).join(', ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: f.fill, borderColor: f.line },
        pressed && (reduceMotion ? { opacity: 0.7 } : { transform: [{ scale: 0.97 }] }),
      ]}
    >
      <View style={styles.cardTop}>
        <View style={[styles.cardIcon, { backgroundColor: f.line }]}>
          <Ionicons name={icon} size={24} color={f.ink} />
        </View>
        {badge ? (
          <View style={[styles.cardBadge, { backgroundColor: theme.surface }]}>
            <Text style={[styles.cardBadgeText, { color: f.ink }]} maxFontSizeMultiplier={1.4} numberOfLines={1}>
              {badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.cardTitle, { color: theme.text }]} maxFontSizeMultiplier={1.8}>{title}</Text>
      <Text style={[styles.cardSubtitle, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.8}>{subtitle}</Text>
    </Pressable>
  );
};

export const HomeScreen: React.FC<Props> = ({ navigation, onSelectTab }) => {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const oneColumn = fontScale >= COMPACT_FONT_SCALE || windowWidth < 350;

  const { state, dispatch } = useApp();
  const theme = getTheme(state.darkMode);
  const reduceMotion = useReduceMotion();
  const lesson = useLessonStart();
  const { vocabulary } = useVocabulary();

  // Entrance: one short fade, skipped under Reduce Motion.
  const fadeAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion) {
      fadeAnim.setValue(1);
      return;
    }
    Animated.timing(fadeAnim, { toValue: 1, duration: motion.base, useNativeDriver: true }).start();
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  // A free lesson holds FREE_SESSION_CAP words (a short session, not a quota):
  // a size saved while Premium falls back to it.
  const isPremium = state.isPremium;
  const lessonSize = state.lessonSize ?? 20;
  useEffect(() => {
    if (!isPremium && lessonSize > FREE_SESSION_CAP) {
      dispatch({ type: 'SET_LESSON_SIZE', size: FREE_SESSION_CAP });
    }
  }, [isPremium, lessonSize, dispatch]);

  // Studied = graded in a quiz or shown as a card (progressStats countStudied).
  // Built-in and custom words, nothing shadowed (meaningVocab progressVocab).
  const effectiveVocab = progressVocab(vocabulary, state.customWords);
  const studiedCount = countStudied(effectiveVocab, state.wordProgress, state.cardsSeenWordIds);
  const myWordsCount = state.customWords.length;

  const navigate = (route: 'Flashcard' | 'Quiz', params?: object) => navigation.navigate(route, params);

  const openFlashcards = () => {
    if (lesson.start(navigate) === 'empty') {
      Alert.alert(t('feature.flashcard.title'), t('feature.unavailable'));
    }
  };

  // Standalone Quiz: no lesson before it, so no lesson state is touched.
  const openQuiz = () => {
    const words = pickPracticeWords(vocabulary, { level: state.level, wordProgress: state.wordProgress });
    if (words.length < MIN_QUIZ_WORDS) {
      Alert.alert(t('quiz.notEnough'), t('quiz.notEnoughBody'), [{ text: t('common.ok') }]);
      return;
    }
    dispatch({ type: 'SET_SESSION_WORDS', words });
    navigation.navigate('Quiz', { source: 'practice' });
  };

  const openMatch = () => navigation.navigate('WordMatch');

  const openMyWords = () => {
    if (onSelectTab) onSelectTab('myWords');
    else navigation.navigate('Main', { initialTab: 'myWords' });
  };

  const showPremiumLink = premiumPromptsAllowed(state);
  const activeLesson = state.activeLesson;
  const statBox = [styles.stat, { backgroundColor: theme.surfaceSecondary }];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <Animated.View style={[styles.body, { opacity: fadeAnim }]}>
            {/* ── Brand ── */}
            <View style={styles.brandBlock}>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                maxFontSizeMultiplier={1.6}
                style={[styles.brandTitle, { color: theme.text }]}
              >
                {t('home.brand')}
              </Text>
              <Text style={[styles.tagline, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.6}>
                {t('home.tagline')}
              </Text>
            </View>

            {/* ── Activity: real data only ── */}
            <View
              style={[
                styles.activity,
                { backgroundColor: theme.surface },
                theme.castsShadow ? elevation(theme, 'sm') : { borderWidth: 1, borderColor: theme.border },
              ]}
            >
              <View style={styles.statRow}>
                <View accessible accessibilityRole="text" accessibilityLabel={t('home.streakA11y', { n: state.streak })} style={statBox}>
                  <MaterialCommunityIcons name="fire" size={20} color={theme.streak} />
                  <Text style={[styles.statValue, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{state.streak}</Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.4}>{t('home.streak')}</Text>
                </View>
                <View accessible accessibilityRole="text" accessibilityLabel={t('home.xpA11y', { n: state.xp })} style={statBox}>
                  <Ionicons name="star" size={18} color={theme.xp} />
                  <Text style={[styles.statValue, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{state.xp}</Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.4}>{t('home.xp')}</Text>
                </View>
                <View accessible accessibilityRole="text" accessibilityLabel={t('home.studiedA11y', { n: studiedCount })} style={statBox}>
                  <Ionicons name="checkmark-done" size={18} color={theme.correct} />
                  <Text style={[styles.statValue, { color: theme.text }]} maxFontSizeMultiplier={1.4}>{studiedCount}</Text>
                  <Text style={[styles.statLabel, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.4}>{t('home.studied')}</Text>
                </View>
              </View>
              <Text
                style={[styles.weekTitle, { color: theme.textSecondary }]}
                maxFontSizeMultiplier={1.3}
                importantForAccessibility="no"
                accessibilityElementsHidden
              >
                {tUpper('home.week')}
              </Text>
              <WeekStrip
                now={Date.now()}
                streak={state.streak}
                lastStudyDate={state.lastStudyDate}
                surface="plain"
                theme={theme}
              />
            </View>

            {/* ── A paused lesson: resumes where it stopped ── */}
            {activeLesson ? (
              <TouchableOpacity
                onPress={() => lesson.resume(navigate)}
                style={[styles.resume, { backgroundColor: theme.family.iris.fill, borderColor: theme.family.iris.line }]}
                accessibilityRole="button"
                accessibilityLabel={t('home.resume')}
                accessibilityHint={t('home.resumeHint')}
              >
                <Ionicons name="play-circle" size={24} color={theme.family.iris.ink} />
                <Text style={[styles.resumeText, { color: theme.text }]} maxFontSizeMultiplier={1.8}>
                  {t('home.resume')}
                </Text>
                <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
              </TouchableOpacity>
            ) : null}

            {/* ── The four features ── */}
            <View style={styles.grid}>
              <View style={oneColumn ? styles.gridColumn : styles.gridRow}>
                <FeatureCard
                  family="iris"
                  icon="albums-outline"
                  title={t('feature.flashcard.title')}
                  subtitle={t('feature.flashcard.sub')}
                  onPress={openFlashcards}
                  theme={theme}
                  reduceMotion={reduceMotion}
                />
                <FeatureCard
                  family="sky"
                  icon="help-circle-outline"
                  title={t('feature.quiz.title')}
                  subtitle={t('feature.quiz.sub')}
                  onPress={openQuiz}
                  theme={theme}
                  reduceMotion={reduceMotion}
                />
              </View>
              <View style={oneColumn ? styles.gridColumn : styles.gridRow}>
                <FeatureCard
                  family="apricot"
                  icon="git-compare-outline"
                  title={t('feature.match.title')}
                  subtitle={t('feature.match.sub')}
                  onPress={openMatch}
                  theme={theme}
                  reduceMotion={reduceMotion}
                />
                <FeatureCard
                  family="seaGreen"
                  icon="bookmark-outline"
                  title={t('feature.myWords.title')}
                  subtitle={t('feature.myWords.sub')}
                  badge={t('feature.myWords.count', { n: myWordsCount })}
                  onPress={openMyWords}
                  theme={theme}
                  reduceMotion={reduceMotion}
                />
              </View>
            </View>

            {/* ── Premium: a quiet link, no claims (see PremiumScreen) ── */}
            {showPremiumLink ? (
              <TouchableOpacity
                onPress={() => navigation.navigate('Premium')}
                style={styles.premiumLink}
                accessibilityRole="button"
                accessibilityLabel={t('home.premiumA11y')}
              >
                <Ionicons name="diamond-outline" size={16} color={theme.textSecondary} />
                <Text style={[styles.premiumText, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.6}>
                  {t('home.premium')}
                </Text>
              </TouchableOpacity>
            ) : null}
          </Animated.View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingBottom: spacing.xxl + spacing.xl, flexGrow: 1 },
  body: { paddingHorizontal: spacing.md + 4, gap: spacing.md },

  brandBlock: { marginTop: spacing.md, gap: 2 },
  brandTitle: { ...typography.h1, lineHeight: undefined },
  tagline: { ...typography.body, fontSize: 15, lineHeight: 21 },

  activity: { borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  statValue: { ...typography.h4, fontVariant: ['tabular-nums'] },
  statLabel: { ...typography.caption, textAlign: 'center' },
  weekTitle: { ...typography.label, marginTop: spacing.xs },

  resume: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouch + 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  resumeText: { ...typography.bodyBold, flex: 1 },

  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12 },
  gridColumn: { gap: 12 },
  card: {
    flex: 1,
    minHeight: 132,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  cardIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full, flexShrink: 1 },
  cardBadgeText: { ...typography.caption, fontFamily: 'Inter_700Bold', fontVariant: ['tabular-nums'] },
  cardTitle: { ...typography.h4 },
  cardSubtitle: { ...typography.caption },

  premiumLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    minHeight: minTouch,
    paddingHorizontal: spacing.md,
  },
  premiumText: { ...typography.caption, fontFamily: 'Inter_600SemiBold' },
});
