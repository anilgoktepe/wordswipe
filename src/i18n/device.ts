/**
 * The device's preferred languages, for uiLangFromDevice / meaningLangFromDevice
 * (src/i18n/languages.ts).  iOS keeps them in AppleLanguages; Intl there is
 * clamped to the app's only localization (en).  Same reading as Word Hunt's.
 */

import { Platform, Settings } from 'react-native';
import { uiLangFromDevice, type UiLang } from './languages';

export function deviceLangs(): string[] | undefined {
  try {
    if (Platform.OS === 'ios') {
      const v = Settings.get('AppleLanguages');
      if (Array.isArray(v)) return v;
    }
    return [Intl.DateTimeFormat().resolvedOptions().locale];
  } catch {
    return undefined;
  }
}

/** The UI language "follow the device" stands for. */
export function deviceUiLang(): UiLang {
  return uiLangFromDevice(deviceLangs());
}
