/**
 * backend/translateRoute.ts
 *
 * Express route handler for POST /api/translate
 *
 * ─── Purpose ───────────────────────────────────────────────────────────────────
 *
 *   Backend proxy for word translation.  The client never touches a provider
 *   directly — keys stay on the server.
 *
 *   DeepL is a paid provider and therefore Premium-only (Sprint 6): it is used
 *   only for a request carrying a valid Premium session token that passes the
 *   paid gate (backend/paidAi/paidAiGate.ts — entitlement, daily translation
 *   quota, global USD budget).  Everyone else — anonymous, Free, a refused or
 *   forged token — gets the free provider (MyMemory).  A refused gate is not
 *   an error here: translation is a convenience, the word can still be added.
 *
 * ─── Request ───────────────────────────────────────────────────────────────────
 *
 *   POST /api/translate
 *   { "text": "calm", "from": "en", "to": "tr" }
 *
 * ─── Response ──────────────────────────────────────────────────────────────────
 *
 *   200  { "translation": "sakin" }
 *   400  { "error": "..." }           bad request
 *   502  { "error": "..." }           no provider produced a translation
 *
 * ─── Cache ─────────────────────────────────────────────────────────────────────
 *
 *   In-memory Map keyed by `from:to:normalizedText`.
 *   TTL: 24 hours.  Word translations rarely change; caching prevents redundant
 *   upstream calls for commonly repeated lookups.
 *   No persistence — resets on server restart, which is acceptable.
 */

import { Router, Request, Response } from 'express';
import { log, safeErrorSummary }     from './logger';
import { getRequestId }              from './middleware/requestId';
import { translateLimiter }          from './middleware/rateLimiter';
import { authorizePaidCall, FEATURES } from './paidAi/paidAiGate';
import { deeplMicroUsd }             from './paidAi/pricing';
import type { PaidAiRuntime }        from './paidAi/runtime';

// ─── Constants ────────────────────────────────────────────────────────────────

// Test mode may point these at loopback fakes (PaidAiConfig.deeplApiUrl /
// myMemoryApiUrl); everywhere else the real endpoints are used.
const DEEPL_URL      = 'https://api-free.deepl.com/v2/translate';
const MYMEMORY_URL   = 'https://api.mymemory.translated.net/get';
const CACHE_TTL_MS   = 24 * 60 * 60 * 1000; // 24 hours
const MAX_TEXT_LEN   = 100;                  // single words/short phrases only

// ─── In-memory cache ──────────────────────────────────────────────────────────

interface CacheEntry {
  translation: string;
  expiresAt:   number;
}

const _cache = new Map<string, CacheEntry>();

function _cacheGet(key: string): string | null {
  const entry = _cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    _cache.delete(key);
    return null;
  }
  return entry.translation;
}

function _cacheSet(key: string, translation: string): void {
  _cache.set(key, { translation, expiresAt: Date.now() + CACHE_TTL_MS });
}

// ─── DeepL language code map ──────────────────────────────────────────────────

const LANG_MAP: Record<string, string> = { en: 'EN', tr: 'TR' };

// ─── Provider helpers ─────────────────────────────────────────────────────────

/**
 * billing: whether DeepL charged for the request.  An HTTP error answer is not
 * billed; a request that timed out, broke off or returned an unreadable body
 * may have been — the caller keeps its cost booked.
 */
type DeepLOutcome = { text: string | null; billing: 'billed' | 'not_billed' | 'unknown' };

async function _translateWithDeepL(
  endpoint: string,
  text: string,
  from: string,
  to: string,
  apiKey: string,
): Promise<DeepLOutcome> {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(endpoint, {
      method:  'POST',
      headers: {
        'Authorization': `DeepL-Auth-Key ${apiKey}`,
        'Content-Type':  'application/json',
      },
      body:   JSON.stringify({
        text:        [text],
        source_lang: LANG_MAP[from],
        target_lang: LANG_MAP[to],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return { text: null, billing: 'not_billed' };
    const data = await res.json() as { translations?: { text: string }[] };
    const translated = data.translations?.[0]?.text?.trim() || null;
    return { text: translated, billing: translated ? 'billed' : 'unknown' };
  } catch {
    clearTimeout(timeout);
    return { text: null, billing: 'unknown' };
  }
}

// MyMemory hata mesajlarını string olarak döndürür — bunları reddet
const MYMEMORY_ERROR_PHRASES = [
  'PLEASE SELECT',
  'MYMEMORY WARNING',
  'QUERY LENGTH',
  'IS AN INVALID',
  'INVALID LANGUAGE',
];

// EN hedefi: sadece Latin + yaygın noktalama izinli
const EN_SCRIPT_RE  = /^[a-zA-ZÀ-ÿ\s\-'",.()\d!?]+$/;
// TR hedefi: Kiril, Arap, CJK, Devanagari vb. yasak
const BAD_SCRIPT_RE = /[\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u3000-\u9FFF\uAC00-\uD7AF]/;

function _validateMyMemoryResult(translated: string, to: string): boolean {
  const upper = translated.toUpperCase();
  if (MYMEMORY_ERROR_PHRASES.some(p => upper.includes(p))) return false;
  if (to === 'en' && !EN_SCRIPT_RE.test(translated))  return false;
  if (BAD_SCRIPT_RE.test(translated))                 return false;
  return true;
}

async function _translateWithMyMemory(
  endpoint: string,
  text: string,
  from: string,
  to: string,
): Promise<string | null> {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), 5000);

  const langPair = `${LANG_MAP[from]}|${LANG_MAP[to]}`;
  const url      = `${endpoint}?q=${encodeURIComponent(text)}&langpair=${langPair}`;

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json() as {
      responseData?:  { translatedText?: string; match?: number };
      responseStatus?: number;
    };

    // responseStatus 206 = rate-limited / over quota
    if (data.responseStatus !== undefined && data.responseStatus !== 200) return null;

    const translated = data.responseData?.translatedText?.trim();
    if (!translated) return null;

    // match=0 means MyMemory found nothing; negative means error
    const matchScore = data.responseData?.match ?? 1;
    if (matchScore <= 0) return null;

    if (!_validateMyMemoryResult(translated, to)) return null;

    return translated;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

// ─── Router ───────────────────────────────────────────────────────────────────

export function createTranslateRouter(rt: PaidAiRuntime): Router {
  const router = Router();
  router.post('/', translateLimiter, (req: Request, res: Response) => _handle(rt, req, res));
  return router;
}

async function _handle(rt: PaidAiRuntime, req: Request, res: Response): Promise<void> {
  const reqId = getRequestId(res);

  // ── Validate request ────────────────────────────────────────────────────────

  const { text, from, to } = req.body ?? {};

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'text is required and must be a non-empty string.' });
    return;
  }
  if (text.trim().length > MAX_TEXT_LEN) {
    res.status(400).json({ error: `text must be ${MAX_TEXT_LEN} characters or fewer.` });
    return;
  }
  if (!LANG_MAP[from] || !LANG_MAP[to] || from === to) {
    res.status(400).json({ error: 'from and to must be "en" or "tr" and must differ.' });
    return;
  }

  const normalizedText = text.trim().toLowerCase();
  const cacheKey       = `${from}:${to}:${normalizedText}`;

  // ── Cache hit ───────────────────────────────────────────────────────────────

  const cached = _cacheGet(cacheKey);
  if (cached) {
    res.json({ translation: cached });
    return;
  }

  // ── DeepL for Premium (through the paid gate), MyMemory for everyone else ──

  const deeplKey = (process.env.DEEPL_API_KEY ?? '').trim();
  const grant = deeplKey && req.headers.authorization
    ? authorizePaidCall(rt.gate, {
        authorization:    req.headers.authorization,
        feature:          FEATURES.translation,
        dedupeMaterial:   null,
        estimateMicroUsd: deeplMicroUsd(text.trim().length),
      })
    : null;
  const reserved = grant && grant.kind === 'reserved' ? grant : null;
  if (grant && grant.kind === 'denied') log.info('translate_premium_refused', reqId, { code: String(grant.body.code) });

  try {
    let deeplResult: string | null = null;
    if (reserved) {
      let billing: DeepLOutcome['billing'] = 'unknown';
      try {
        const out = await _translateWithDeepL(rt.config.deeplApiUrl ?? DEEPL_URL, text.trim(), from, to, deeplKey);
        deeplResult = out.text;
        billing = out.billing;
      } finally {
        // DeepL bills characters it translated.  The quota unit is used only
        // when the learner got a DeepL translation.  The global budget keeps
        // the cost unless DeepL answered with an error (not billed): a timed
        // out or broken request may still have been billed.
        reserved.settle({
          userCharged:    deeplResult !== null,
          actualMicroUsd: billing === 'not_billed' ? 0 : deeplMicroUsd(text.trim().length),
          result:         null,
        });
      }
    }
    const translation   = deeplResult ?? await _translateWithMyMemory(rt.config.myMemoryApiUrl ?? MYMEMORY_URL, text.trim(), from, to);
    const provider      = deeplResult ? 'deepl' : 'mymemory';

    if (!translation || translation.toLowerCase() === normalizedText) {
      res.status(502).json({ error: 'No translation found.' });
      return;
    }

    _cacheSet(cacheKey, translation);
    log.info('translate_ok', reqId, { from, to, provider });
    res.json({ translation });

  } catch (err) {
    const errSummary = safeErrorSummary(err);
    log.error('translate_exception', reqId, { errCode: errSummary.code, errMessage: errSummary.message });
    res.status(502).json({ error: 'Translation request failed.' });
  }
}
