/**
 * backend/paidAi/runtime.ts
 *
 * Builds, once at startup, everything the Premium endpoints share: the
 * App Store JWS verifier, the App Store Server API client, the persistent
 * store and the gate's dependencies.
 *
 * Any problem — missing credentials in strict mode, an unopenable database,
 * an unpriced model — turns paid features OFF (503), never on.  Free
 * features are unaffected.  Reasons are logged; secrets never are.
 */

import { createPrivateKey, randomBytes, X509Certificate } from 'crypto';
import fs from 'fs';
import { AppleJwsVerifier, appleRootCaDer } from '../apple/jwsVerifier';
import { AppStoreServerApi } from '../apple/appStoreServerApi';
import { openPaidAiStore, type PaidAiStore } from '../store/paidAiStore';
import { worstCaseMicroUsd } from './pricing';
import type { GateDeps } from './paidAiGate';
import type { PaidAiConfig } from '../env';
import { log } from '../logger';

/** Devices that may hold a session for one subscription at the same time. */
export const MAX_DEVICES_PER_SUBSCRIPTION = 5;
/** Session token lifetime.  Entitlement is re-checked on every call regardless. */
export const SESSION_TOKEN_TTL_SECONDS = 24 * 60 * 60;
/** How often stored results past their hour are deleted, traffic or not. */
const STORE_PRUNE_EVERY_MS = 10 * 60 * 1000;

export interface PaidAiRuntime {
  config:         PaidAiConfig;
  /** null → paid features are on. */
  unavailableReason: string | null;
  store:          PaidAiStore | null;
  verifier:       AppleJwsVerifier;
  appleApi:       AppStoreServerApi | null;
  gate:           GateDeps;
  /** Worst-case cost of one detailed analysis with the configured model. */
  analysisEstimateMicroUsd: number | null;
}

export function createPaidAiRuntime(cfg: PaidAiConfig, model: string): PaidAiRuntime {
  const reasons = [...cfg.disabledReasons];

  // ── Trust anchors ───────────────────────────────────────────────────────────
  const roots = [appleRootCaDer()];
  if (cfg.testMode && cfg.testRootCaFile) {
    try { roots.push(new X509Certificate(fs.readFileSync(cfg.testRootCaFile)).raw); }
    catch { reasons.push('APPLE_TEST_ROOT_CA_FILE is not a certificate.'); }
  }
  const verifier = new AppleJwsVerifier(roots);

  // ── App Store Server API ────────────────────────────────────────────────────
  let appleApi: AppStoreServerApi | null = null;
  if (cfg.appleApiConfigured) {
    try {
      // Railway / .env may carry the .p8 with literal "\n" sequences.
      const pem = (process.env.APPLE_IAP_PRIVATE_KEY ?? '').trim().replace(/\\n/g, '\n');
      const privateKey = createPrivateKey(pem);
      if (privateKey.asymmetricKeyType !== 'ec') throw new Error('not EC');
      appleApi = new AppStoreServerApi({
        keyId:      (process.env.APPLE_IAP_KEY_ID ?? '').trim(),
        issuerId:   (process.env.APPLE_IAP_ISSUER_ID ?? '').trim(),
        privateKey,
        bundleId:   cfg.bundleId,
        appAppleId: cfg.appAppleId,
        verifier,
        baseUrlOverride: cfg.testMode ? cfg.appleApiBaseUrl : null,
      });
    } catch {
      reasons.push('APPLE_IAP_PRIVATE_KEY is not a valid EC private key.');
    }
  }

  // ── Price of the configured model ───────────────────────────────────────────
  const analysisEstimateMicroUsd = worstCaseMicroUsd(model);
  if (analysisEstimateMicroUsd === null) reasons.push('The configured OpenAI model has no price in backend/paidAi/pricing.ts.');

  // ── Session secret ──────────────────────────────────────────────────────────
  const tokenSecret = cfg.tokenSecretConfigured
    ? (process.env.ENTITLEMENT_TOKEN_SECRET ?? '').trim()
    : randomBytes(32).toString('hex');

  // ── Store (only when everything else is in place) ───────────────────────────
  let store: PaidAiStore | null = null;
  if (reasons.length === 0 && cfg.dbPath) {
    try { store = openPaidAiStore(cfg.dbPath); }
    catch { reasons.push('The paid AI store could not be opened (PAID_AI_DB_PATH).'); }
  }
  if (!store && reasons.length === 0) reasons.push('No paid AI store.');
  if (store) {
    const s = store;
    const prune = () => {
      try { s.prune(Date.now()); }
      catch { log.warn('paid_ai_store_prune_failed', null, {}); }
    };
    prune();
    setInterval(prune, STORE_PRUNE_EVERY_MS).unref();
  }

  const unavailableReason = reasons.length ? reasons.join(' ') : null;
  log[unavailableReason ? 'warn' : 'info']('paid_ai_status', null, {
    enabled:              unavailableReason === null,
    reason:               unavailableReason,
    strict:               cfg.strict,
    testMode:             cfg.testMode,
    appleApi:             appleApi !== null,
    allowedEnvironments:  cfg.allowedEnvironments.join(','),
    premiumDailyAnalyses: cfg.premiumDailyAnalyses,
    dailyBudgetUsd:       cfg.dailyBudgetMicroUsd / 1e6,
    monthlyBudgetUsd:     cfg.monthlyBudgetMicroUsd / 1e6,
    ...(cfg.allowedEnvironments.includes('Sandbox') ? {
      sandboxDailyAnalyses:    cfg.sandboxDailyAnalyses,
      sandboxDailyBudgetUsd:   cfg.sandboxDailyBudgetMicroUsd / 1e6,
      sandboxMonthlyBudgetUsd: cfg.sandboxMonthlyBudgetMicroUsd / 1e6,
    } : {}),
  });

  return {
    config: cfg,
    unavailableReason,
    store,
    verifier,
    appleApi,
    analysisEstimateMicroUsd,
    gate: {
      store,
      tokenSecret,
      now:                   () => Date.now(),
      allowedEnvironments:   cfg.allowedEnvironments,
      limits:                { 'sentence-analysis': cfg.premiumDailyAnalyses, translation: cfg.premiumDailyTranslations },
      dailyBudgetMicroUsd:   cfg.dailyBudgetMicroUsd,
      monthlyBudgetMicroUsd: cfg.monthlyBudgetMicroUsd,
      sandboxLimits:                { 'sentence-analysis': cfg.sandboxDailyAnalyses, translation: cfg.premiumDailyTranslations },
      sandboxDailyBudgetMicroUsd:   cfg.sandboxDailyBudgetMicroUsd,
      sandboxMonthlyBudgetMicroUsd: cfg.sandboxMonthlyBudgetMicroUsd,
      unavailableReason,
    },
  };
}
