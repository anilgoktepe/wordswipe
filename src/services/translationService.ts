/**
 * translationService.ts
 *
 * Client-side translation helper for AddWordScreen.
 *
 * Calls the backend proxy at /api/translate instead of a public API directly.
 * The DeepL key never leaves the server.
 *
 * Returns null on any failure — the caller falls back to manual entry.
 *
 * A Premium session token, when one is held, is sent so the server may use
 * DeepL; without it the server uses its free provider.  Free users need none.
 *
 * ─── URL resolution ───────────────────────────────────────────────────────────
 *
 *   Backend URL comes from API_BASE_URL in src/config/apiConfig.ts.
 *   Set EXPO_PUBLIC_API_URL in .env to override for real-device / production.
 *   See apiConfig.ts for the full resolution rules.
 */

import { API_BASE_URL } from '../config/apiConfig';
import { currentSessionToken } from './entitlementService';

let _activeController: AbortController | null = null;

export async function translateWord(
  text: string,
  from: 'en' | 'tr',
  to: 'en' | 'tr',
): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 2) return null;
  if (!API_BASE_URL) return null; // no backend in this build

  _activeController?.abort();
  const controller = new AbortController();
  _activeController = controller;
  const { signal } = controller;

  try {
    const timeout = setTimeout(() => controller.abort(), 6000);

    const token = currentSessionToken();
    const res = await fetch(`${API_BASE_URL}/api/translate`, {
      method:  'POST',
      headers: token
        ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ text: trimmed, from, to }),
      signal,
    });

    clearTimeout(timeout);

    if (!res.ok) {
      if (__DEV__) console.warn(`[translate] ${res.status} from ${API_BASE_URL}/api/translate`);
      return null;
    }

    const data = await res.json() as { translation?: string };
    const translation = data.translation?.trim();

    if (!translation) return null;
    if (translation.toLowerCase() === trimmed.toLowerCase()) return null;

    return translation;
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return null;
    if (__DEV__) console.warn('[translate] fetch failed:', err);
    return null;
  }
}
