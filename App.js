import 'react-native-gesture-handler';
import React, { useEffect, useCallback, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Platform } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from '@expo-google-fonts/inter';
import { AppProvider, useApp } from './src/context/AppContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { SoundService } from './src/utils/sound';

// Keep the splash screen visible while we load resources
SplashScreen.preventAutoHideAsync().catch(() => {
  // Fails gracefully on web
});

// Notification handler + the one launch-time permission request (native only).
// The reminders themselves are scheduled by AppNavigator (services/
// streakNotification, curiosityNotification) with stable identifiers.  This
// used to cancel ALL scheduled notifications and then schedule a
// `{ hour, minute, repeats }` trigger with no `type`, which expo-notifications
// 55 rejects (parseTrigger → TypeError, swallowed below): the 20:00 reminder
// never existed, and the cancel could wipe AppNavigator's reminders when it
// ran after them.  ws_streak_reminder already covers 20:00, and only when the
// user has not studied today.
async function setUpNotifications() {
  if (Platform.OS === 'web') return;
  try {
    const Notifications = await import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    // Check existing permission before prompting to avoid repeated iOS dialogs.
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    if (existingStatus !== 'granted') {
      await Notifications.requestPermissionsAsync();
    }
  } catch (e) {
    // Notifications not available in this environment
  }
}

// Follows the in-app theme, not the system one: with "auto", the app's dark
// mode on a light-mode phone drew dark status-bar icons on a dark background.
function ThemedStatusBar() {
  const { state } = useApp();
  return <StatusBar style={state.darkMode ? 'light' : 'dark'} />;
}

export default function App() {
  const [appReady, setAppReady] = useState(false);

  // Load all Inter weights used across the typography system.
  // useFonts returns [loaded, error]; splash stays visible until loaded = true.
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    async function prepare() {
      try {
        // Notification handler and permission, in background
        setUpNotifications();
        // Preload native sounds (no-op on web)
        SoundService.init();
        // Small delay to ensure AppContext hydrates before showing UI
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (e) {
        console.warn('App prepare error:', e);
      } finally {
        setAppReady(true);
      }
    }
    prepare();
  }, []);

  // Hide splash only when BOTH fonts are loaded AND app state is ready.
  const onLayoutRootView = useCallback(async () => {
    if (appReady && fontsLoaded) {
      await SplashScreen.hideAsync().catch(() => {});
    }
  }, [appReady, fontsLoaded]);

  // Keep splash visible until everything is ready — no flash of unstyled text.
  if (!appReady || !fontsLoaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={styles.container} onLayout={onLayoutRootView}>
      <SafeAreaProvider>
        <AppProvider>
          <AppNavigator />
          <ThemedStatusBar />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
