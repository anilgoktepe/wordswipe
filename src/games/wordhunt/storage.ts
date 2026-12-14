// Word Hunt keeps its own AsyncStorage keys, one saved game per game
// language, and never touches the app state (@wordswipe_state).  A missing or
// broken save just means a new puzzle.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { GameLang, WordHuntSave, parseSave } from './engine';

const gameKey = (lang: GameLang) => `@wordswipe_wordhunt_v1_${lang}`;
const LANG_KEY = '@wordswipe_wordhunt_lang_v1';

export async function loadGame(lang: GameLang): Promise<WordHuntSave | null> {
  try { return parseSave(await AsyncStorage.getItem(gameKey(lang))); } catch { return null; }
}

export async function saveGame(save: WordHuntSave): Promise<void> {
  try { await AsyncStorage.setItem(gameKey(save.puzzle.lang), JSON.stringify(save)); } catch { /* next save retries */ }
}

export async function loadLang(): Promise<GameLang> {
  try { return (await AsyncStorage.getItem(LANG_KEY)) === 'tr' ? 'tr' : 'en'; } catch { return 'en'; }
}

export async function saveLang(lang: GameLang): Promise<void> {
  try { await AsyncStorage.setItem(LANG_KEY, lang); } catch { /* default next time */ }
}
