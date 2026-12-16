import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { HomeScreen } from '../screens/HomeScreen';
import { StatsScreen } from '../screens/StatsScreen';
import { MyWordsScreen } from '../screens/MyWordsScreen';
import { useApp } from '../context/AppContext';
import { getTheme, radius } from '../utils/theme';
import { t } from '../i18n/strings';

// WordSwipe Global (Phase 1): three tabs.  Stats is the Profile tab; Settings
// opens from it as a pushed screen (AppNavigator).
type TabName = 'home' | 'myWords' | 'profile';

interface Tab {
  name: TabName;
  iconFocused: keyof typeof Ionicons.glyphMap;
  iconUnfocused: keyof typeof Ionicons.glyphMap;
  label: string;
}

// Built at render: t() follows the UI language, which is set after this
// module loads (AppNavigator).
const tabs = (): Tab[] => [
  { name: 'home',    iconFocused: 'home',          iconUnfocused: 'home-outline',          label: t('tabs.home') },
  { name: 'myWords', iconFocused: 'bookmark',      iconUnfocused: 'bookmark-outline',      label: t('tabs.myWords') },
  { name: 'profile', iconFocused: 'person-circle', iconUnfocused: 'person-circle-outline', label: t('tabs.profile') },
];

// Bar content height; the bottom safe-area inset (home indicator) is added on
// top, so a phone without one (iPhone SE) does not get 20 pt of dead space.
const TAB_BAR_CONTENT_HEIGHT = 50;

interface Props {
  navigation: any;
  route?: { params?: { initialTab?: TabName } };
}

export const TabNavigator: React.FC<Props> = ({ navigation, route }) => {
  const [activeTab, setActiveTab] = useState<TabName>(route?.params?.initialTab ?? 'home');
  // The tab also goes into Main's params: a UI-language change remounts the
  // navigator from its saved state, and the user must land on the same tab.
  const selectTab = useCallback((tab: TabName) => {
    setActiveTab(tab);
    navigation.setParams({ initialTab: tab });
  }, [navigation]);
  const { state } = useApp();
  const theme = getTheme(state.darkMode);
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'ios' ? 8 : 4);
  const tabBarHeight = TAB_BAR_CONTENT_HEIGHT + bottomPad;

  const renderScreen = () => {
    switch (activeTab) {
      case 'home':            return <HomeScreen navigation={navigation} onSelectTab={selectTab} />;
      case 'myWords':         return <MyWordsScreen navigation={navigation} />;
      case 'profile':         return <StatsScreen navigation={navigation} />;
    }
  };

  // On web: position:fixed pins to the actual viewport regardless of overflow.
  // On native: position:absolute within the root View works as normal.
  const tabBarPositionStyle = Platform.select({
    web: {
      position: 'fixed' as any,
      bottom: 0,
      left: 0,
      right: 0,
      zIndex: 9999,
    } as any,
    default: {
      position: 'absolute' as const,
      bottom: 0,
      left: 0,
      right: 0,
      zIndex: 100,
    },
  });

  return (
    <View style={styles.root}>
      {/* Screen content — paddingBottom clears the fixed tab bar */}
      <View style={[styles.screenArea, { paddingBottom: tabBarHeight }]}>
        {renderScreen()}
      </View>

      {/* Tab Bar */}
      {/* iOS: only "tabbar" becomes UIAccessibilityTraitTabBar in React Native
          ("tablist" carries no trait), so VoiceOver says "tab, 1 of 5". */}
      <View
        accessibilityRole={Platform.OS === 'ios' ? 'tabbar' : 'tablist'}
        style={[
          styles.tabBar,
          tabBarPositionStyle,
          {
            height: tabBarHeight,
            paddingBottom: bottomPad,
            backgroundColor: theme.surface,
            borderTopColor: theme.border,
          },
        ]}
      >
        {tabs().map(tab => {
          const focused = activeTab === tab.name;
          const iconColor = focused ? theme.primary : theme.textTertiary;
          const iconName = focused ? tab.iconFocused : tab.iconUnfocused;
          return (
            <TouchableOpacity
              key={tab.name}
              onPress={() => selectTab(tab.name)}
              activeOpacity={0.75}
              style={styles.tabItem}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: focused }}
            >
              {focused && (
                <View style={[styles.activePill, { backgroundColor: theme.primary }]} />
              )}
              <Ionicons
                name={iconName}
                size={focused ? 26 : 24}
                color={iconColor}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: iconColor, fontWeight: focused ? '700' : '500' },
                ]}
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  screenArea: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    gap: 3,
    paddingTop: 2,
  },
  activePill: {
    position: 'absolute',
    top: -8,
    width: 32,
    height: 3,
    borderRadius: radius.full,
  },
  tabLabel: { fontSize: 11, letterSpacing: 0.1 },
});
