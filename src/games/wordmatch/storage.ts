// Word Match keeps its own AsyncStorage record (engine.ts MatchRecord): it is
// not lesson XP and not SRS progress, so it lives apart from the app state.
// A round in progress is not saved — rounds are short, and a fresh round is
// the safe answer to a restart.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_RECORD, parseRecord, type MatchRecord } from './engine';

const RECORD_KEY = '@wordswipe_wordmatch_record_v1';

export async function loadRecord(): Promise<MatchRecord> {
  try { return parseRecord(await AsyncStorage.getItem(RECORD_KEY)); } catch { return EMPTY_RECORD; }
}

export async function saveRecord(rec: MatchRecord): Promise<void> {
  try { await AsyncStorage.setItem(RECORD_KEY, JSON.stringify(rec)); } catch { /* next round retries */ }
}
