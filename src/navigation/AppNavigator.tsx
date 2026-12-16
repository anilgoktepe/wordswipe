import React, { useEffect, useRef, useCallback, useMemo } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import { NavigationContainer, useNavigationContainerRef, type NavigationState } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useApp } from '../context/AppContext';
import { useEntitlementSync, useSentenceAwardRecovery } from '../hooks/useSubscription';
import { useVocabulary } from '../hooks/useVocabulary';
import { deviceUiLang } from '../i18n/device';
import { setUiLang } from '../i18n/strings';
import { MeaningLangGate } from '../components/MeaningLangPicker';
import { LevelSelectionScreen } from '../screens/LevelSelectionScreen';
import { FlashcardScreen } from '../screens/FlashcardScreen';
import { QuizScreen } from '../screens/QuizScreen';
import { ResultsScreen } from '../screens/ResultsScreen';
import { DifficultWordsScreen } from '../screens/DifficultWordsScreen';
import { SentenceBuilderScreen } from '../screens/SentenceBuilderScreen';
import { PremiumScreen } from '../screens/PremiumScreen';
import { MyWordsScreen } from '../screens/MyWordsScreen';
import { AddWordScreen } from '../screens/AddWordScreen';
import { WordHuntScreen } from '../screens/WordHuntScreen';
import { WordMatchScreen } from '../screens/WordMatchScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TabNavigator } from './TabNavigator';
import { useDailyReminder } from '../hooks/useDailyReminder';
import type { LessonKind } from '../utils/activeLesson';
import type { SessionFocus } from '../utils/adPolicy';

export type RootStackParamList = {
  LevelSelection: undefined;
  Main: { initialTab?: 'home' | 'myWords' | 'profile' } | undefined;
  Flashcard: { kind?: 'redo' | 'practice'; focus?: SessionFocus } | undefined;
  Quiz: {
    selfRatings?: Record<number, 'know' | 'dont_know'>;
    source?: 'lesson' | 'review' | 'difficult' | 'myWords' | 'practice';
    kind?: LessonKind;
    focus?: SessionFocus;
  } | undefined;
  Results: { kind?: LessonKind; focus?: SessionFocus; replay?: 'quiz' } | undefined;
  /** The word library ("Kelime Havuzu"): words by SRS stage plus custom words. */
  DifficultWords: { initialFilter?: 'difficult' | 'all' | 'learning' | 'reviewing' | 'mastered' | 'custom' } | undefined;
  Settings: undefined;
  SentenceBuilder: { wordIds?: number[] } | undefined;
  Premium: undefined;
  MyWords: undefined;
  AddWord: { wordId?: number } | undefined;
  /** Out of the active UX (WordSwipe Global, 2026-12-15); kept registered. */
  WordHunt: undefined;
  WordMatch: { source?: 'mine' } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export const AppNavigator: React.FC = () => {
  const { state, isLoaded, dispatch } = useApp();
  // Read through a ref: the notification listener below keeps the first
  // render's callback, from before the saved meaning language loaded.
  const { pool } = useVocabulary();
  const poolRef = useRef(pool);
  poolRef.current = pool;
  const navigationRef = useNavigationContainerRef<RootStackParamList>();

  // UI language (Phase 2): the user's choice, else the device's.  Set before
  // any screen renders, so t() is right from the first frame.  A change
  // remounts the navigator under a new key — every screen re-reads its text —
  // and the remount starts from the last navigation state, so the user stays
  // where they were (Settings).
  const deviceUi = useMemo(deviceUiLang, []);
  const uiLang = state.uiLang ?? deviceUi;
  setUiLang(uiLang);
  const navState = useRef<NavigationState | undefined>(undefined);

  // IAP connection + server-verified Premium state (launch and foreground).
  useEntitlementSync(isLoaded);
  // Sentence Builder awards whose response was lost (launch and foreground).
  useSentenceAwardRecovery(isLoaded);
  // The one daily reminder (§5): re-planned on load, after study and on foreground.
  useDailyReminder(isLoaded);

  /**
   * Stores a wordId from a tapped challenge notification.
   * Used to survive the async gap between notification tap and state/nav readiness.
   */
  const pendingChallengeWordId = useRef<number | null>(null);

  // ── Navigate to quiz for the challenge word ──────────────────────────────────
  // Wrapped in useCallback so it can be called safely from both effects.
  // dispatch and navigationRef are stable references (never change after mount).
  const navigateToChallenge = useCallback(
    (wordId: number) => {
      const word = poolRef.current.find(w => w.id === wordId);
      if (!word) {
        pendingChallengeWordId.current = null;
        return;
      }

      // Set this word as the sole session word so the quiz tests only it
      dispatch({ type: 'SET_SESSION_WORDS', words: [word] });
      pendingChallengeWordId.current = null;

      // Poll until NavigationContainer is ready instead of relying on a fixed delay.
      // Retries every 50 ms for up to 2 seconds, then gives up gracefully.
      let attempts = 0;
      const tryNavigate = () => {
        try {
          if (navigationRef.isReady()) {
            navigationRef.navigate('Quiz');
            return;
          }
        } catch (_) {
          // isReady() threw — container not yet mounted
        }
        if (attempts < 40) {
          attempts++;
          setTimeout(tryNavigate, 50);
        }
      };
      tryNavigate();
    },
    [dispatch, navigationRef],
  );

  // ── Notification tap handler ─────────────────────────────────────────────────
  useEffect(() => {
    if (Platform.OS === 'web') return;

    let responseSubscription: { remove: () => void } | null = null;

    (async () => {
      try {
        const Notif = await import('expo-notifications');

        // Challenge notifications are no longer scheduled (Sprint 8.5, one daily
        // reminder); one delivered before the update still opens its quiz.
        // ── Case 1: app was killed and user tapped the notification to launch it ──
        // getLastNotificationResponseAsync returns the tap that cold-started the app.
        // We guard with a 30-second freshness check to avoid stale navigation when
        // the user opens the app normally (without tapping a notification).
        const lastResponse = await Notif.getLastNotificationResponseAsync();
        if (lastResponse) {
          const data = lastResponse.notification.request.content.data;
          if (data?.type === 'challenge' && typeof data?.wordId === 'number') {
            // Normalise notification.date: iOS returns seconds, some environments ms
            const rawDate = lastResponse.notification.date;
            const notifMs = rawDate > 1e12 ? rawDate : rawDate * 1000;
            const ageMs   = Date.now() - notifMs;

            if (ageMs < 30_000) {
              // Fresh tap — store and process once state is confirmed loaded
              pendingChallengeWordId.current = data.wordId as number;
            }
          }
        }

        // ── Case 2: app is already running (background or foreground) ────────────
        // The listener fires immediately when the user taps the notification banner.
        // State is already loaded at this point, so navigate directly.
        responseSubscription = Notif.addNotificationResponseReceivedListener(response => {
          const data = response.notification.request.content.data;
          if (data?.type === 'challenge' && typeof data?.wordId === 'number') {
            navigateToChallenge(data.wordId as number);
          }
        });
      } catch (_) {
        // expo-notifications unavailable (e.g., bare workflow without permissions)
      }
    })();

    return () => {
      responseSubscription?.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Process pending tap once state is loaded (killed-app path) ───────────────
  useEffect(() => {
    if (!isLoaded || pendingChallengeWordId.current === null) return;
    navigateToChallenge(pendingChallengeWordId.current);
  }, [isLoaded, navigateToChallenge]);

  // ── Loading screen ────────────────────────────────────────────────────────────
  if (!isLoaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5F7FA' }}>
        <ActivityIndicator size="large" color="#6C63FF" />
      </View>
    );
  }

  const hasLevel = !!state.level;

  return (
    <NavigationContainer
      key={uiLang}
      ref={navigationRef}
      initialState={navState.current}
      onStateChange={s => { navState.current = s; }}
    >
      <Stack.Navigator
        id="root"
        initialRouteName={hasLevel ? 'Main' : 'LevelSelection'}
        // statusBarStyle: with the iOS 27 SDK the top screen decides the status
        // bar; without it the icons follow the system theme, not the app's.
        screenOptions={{ headerShown: false, animation: 'slide_from_right', statusBarStyle: state.darkMode ? 'light' : 'dark' }}
      >
        <Stack.Screen name="LevelSelection" component={LevelSelectionScreen} />
        {/* Main is the Tab Navigator */}
        <Stack.Screen name="Main" component={TabNavigator} options={{ animation: 'fade' }} />
        <Stack.Screen
          name="Flashcard"
          component={FlashcardScreen}
          options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        <Stack.Screen
          name="Quiz"
          component={QuizScreen}
          options={{ animation: 'slide_from_right', gestureEnabled: false }}
        />
        <Stack.Screen
          name="Results"
          component={ResultsScreen}
          options={{ animation: 'fade', gestureEnabled: false }}
        />
        <Stack.Screen
          name="DifficultWords"
          component={DifficultWordsScreen}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="SentenceBuilder"
          component={SentenceBuilderScreen}
          options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        <Stack.Screen
          name="Premium"
          component={PremiumScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="MyWords"
          component={MyWordsScreen}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="AddWord"
          component={AddWordScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="WordHunt"
          component={WordHuntScreen}
          options={{ animation: 'slide_from_right', gestureEnabled: false }}
        />
        <Stack.Screen
          name="WordMatch"
          component={WordMatchScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        {/* Profile → Ayarlar (WordSwipe Global: Settings is no longer a tab). */}
        <Stack.Screen
          name="Settings"
          component={SettingsScreen}
          options={{ animation: 'slide_from_right' }}
        />
      </Stack.Navigator>
      {/* After onboarding, a missing or no-longer-offered meaning language is asked for before any session. */}
      <MeaningLangGate />
    </NavigationContainer>
  );
};
