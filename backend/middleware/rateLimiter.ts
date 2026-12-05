/**
 * backend/middleware/rateLimiter.ts
 *
 * Per-client rate limiting (IP; IPv6 /56 — see clientKey) for the API routes.
 *
 * ─── Limits ────────────────────────────────────────────────────────────────────
 *
 *   DETAILED_ANALYSIS_LIMITER
 *     Window : 15 minutes
 *     Max    : 30 requests per IP
 *     Route  : POST /api/sentence-analysis/detailed
 *
 *   Rationale: a normal user doing focused vocabulary practice will not hit
 *   30 requests in 15 minutes.  This blocks automated abuse while staying
 *   invisible to real users.
 *
 * ─── Behaviour on limit hit ────────────────────────────────────────────────────
 *
 *   • HTTP 429 with a safe JSON body
 *   • `Retry-After` header set automatically by express-rate-limit
 *   • No stack trace or internal detail exposed
 *   • The hit is logged with the request ID and IP for observability
 *
 * ─── Override for tests / CI ──────────────────────────────────────────────────
 *
 *   Set DISABLE_RATE_LIMIT=true to skip limiting entirely (tests / local dev).
 */

import { isIP }                      from 'net';
import rateLimit, { ipKeyGenerator, type Options } from 'express-rate-limit';
import type { Request, Response }     from 'express';
import { log }                        from '../logger';
import { getRequestId }               from './requestId';

// ─── Client key ───────────────────────────────────────────────────────────────
//
// One key per client network, shared by every per-client limit (these rate
// limiters and the AI budget):
//   • IPv4                     → the address
//   • IPv4-mapped IPv6         → the IPv4 address (::ffff:1.2.3.4 = 1.2.3.4)
//   • IPv6                     → its /56 network.  A single subscriber usually
//                                holds a /64 or /56, i.e. billions of addresses;
//                                keying on the full address let one client
//                                rotate host bits to get a fresh limit each time.
//
// req.ip is the client address as seen through `trust proxy` (server.ts): the
// address the edge proxy appended, not anything the client wrote into
// X-Forwarded-For.  A value that is not an IP address (only possible if a
// proxy passed a client-written header through untouched) gets no bucket of
// its own, so it cannot be varied to mint fresh limits.

const IPV6_SUBNET = 56;

export function clientKey(req: Pick<Request, 'ip'>): string {
  return req.ip && isIP(req.ip) ? ipKeyGenerator(req.ip, IPV6_SUBNET) : 'unknown';
}

// ─── Shared handler for all 429 responses ─────────────────────────────────────

function _onLimitReached(req: Request, res: Response): void {
  const reqId = getRequestId(res);

  // Log with IP (no sentence content — just the fact that a limit was hit).
  log.warn('rate_limit_hit', reqId, {
    ip:     req.ip ?? 'unknown',
    client: clientKey(req),
    path:   req.path,
    method: req.method,
  });

  // Safe, generic response — no internal detail.
  res.status(429).json({
    error:   'Too many requests',
    message: 'Rate limit exceeded. Please wait a moment before trying again.',
    retryAfterSeconds: Math.ceil(
      (res.getHeader('Retry-After') as number | undefined ?? 60)
    ),
  });
}

// ─── Limiter factory ──────────────────────────────────────────────────────────

function _makeLimiter(opts: Partial<Options>) {
  if (process.env.DISABLE_RATE_LIMIT === 'true') {
    // Passthrough middleware — no limiting.
    return (_req: Request, _res: Response, next: () => void) => next();
  }

  return rateLimit({
    windowMs:         15 * 60 * 1000, // 15 minutes
    max:              30,
    standardHeaders:  true,            // Adds RateLimit-* headers (RFC 6585)
    legacyHeaders:    false,           // Suppress deprecated X-RateLimit-* headers
    handler:          _onLimitReached,
    keyGenerator:     clientKey,
    ...opts,
  });
}

// ─── Exported limiters ────────────────────────────────────────────────────────

/**
 * Rate limiter for the premium detailed-analysis endpoint.
 * 30 requests per IP per 15-minute window.
 */
export const detailedAnalysisLimiter = _makeLimiter({ max: 30 });

/**
 * Rate limiter for the translation endpoint.
 * 60 requests per IP per minute — lenient for single-word lookups,
 * still blocks automated scraping at scale.
 */
export const translateLimiter = _makeLimiter({
  windowMs: 60 * 1000, // 1 minute
  max:      60,
});

/**
 * POST /api/entitlement/verify — each call may query the App Store Server
 * API.  The app verifies on launch, on return to the foreground and after a
 * purchase or restore: 20 per 15 minutes is far above that.
 */
export const entitlementVerifyLimiter = _makeLimiter({ max: 20 });

/** GET /api/entitlement/status — local reads only. */
export const entitlementStatusLimiter = _makeLimiter({ max: 60 });

/** POST /api/sentence-analysis/awards — local reads only (award recovery). */
export const sentenceAwardsLimiter = _makeLimiter({ max: 60 });

/**
 * POST /api/apple/notifications — unauthenticated; each request parses a
 * certificate chain and a refused one is logged.  Apple sends from a few
 * addresses, so the cap is generous; a 429 is retried by Apple later.
 */
export const appleNotificationsLimiter = _makeLimiter({ windowMs: 60 * 1000, max: 120 });
