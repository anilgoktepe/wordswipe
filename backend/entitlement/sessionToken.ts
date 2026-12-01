/**
 * backend/entitlement/sessionToken.ts
 *
 * The short-lived credential the app presents on paid endpoints after
 * POST /api/entitlement/verify has checked an App Store-signed transaction:
 *
 *   ws1.<base64url(JSON claims)>.<base64url(HMAC-SHA256(secret, "ws1.<claims>"))>
 *
 *   claims: { v: 1, sub: originalTransactionId, dev: installId, env, iat, exp }
 *           (iat / exp in seconds)
 *
 * A token proves only "this server verified subscription `sub` for device
 * `dev` recently".  It is NOT an entitlement: every paid call re-reads the
 * subscription record (expiry, refund, environment) and the device list from
 * the store, so a refund or expiry takes effect before the token expires.
 *
 * Tokens are never logged.
 */

import { createHmac, timingSafeEqual } from 'crypto';

const PREFIX = 'ws1';
const MAX_TOKEN_LENGTH = 1024;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

export interface SessionClaims {
  v:   1;
  /** originalTransactionId of the subscription. */
  sub: string;
  /** installId of the device the token was issued to. */
  dev: string;
  /** App Store environment of the verified purchase. */
  env: string;
  iat: number;
  exp: number;
}

function _sign(secret: string, signingInput: string): Buffer {
  return createHmac('sha256', secret).update(signingInput).digest();
}

export function issueSessionToken(
  secret: string,
  claims: { sub: string; dev: string; env: string; exp: number },
  now: number = Date.now(),
): string {
  const full: SessionClaims = { v: 1, sub: claims.sub, dev: claims.dev, env: claims.env, iat: Math.floor(now / 1000), exp: claims.exp };
  const payload = Buffer.from(JSON.stringify(full)).toString('base64url');
  const signingInput = `${PREFIX}.${payload}`;
  return `${signingInput}.${_sign(secret, signingInput).toString('base64url')}`;
}

/** The claims of a valid, unexpired token; null for anything else. */
export function verifySessionToken(secret: string, token: unknown, now: number = Date.now()): SessionClaims | null {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX || !B64URL_RE.test(parts[1]) || !B64URL_RE.test(parts[2])) return null;

  // Compare the canonical text, not decoded bytes: base64url decoding ignores
  // the last character's unused bits, which would give one signature several
  // valid spellings.
  const expected = Buffer.from(_sign(secret, `${parts[0]}.${parts[1]}`).toString('base64url'));
  const given    = Buffer.from(parts[2]);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  let claims: SessionClaims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims || claims.v !== 1 || typeof claims.sub !== 'string' || typeof claims.dev !== 'string' ||
      typeof claims.env !== 'string' || typeof claims.exp !== 'number') {
    return null;
  }
  if (claims.exp * 1000 <= now) return null;
  return claims;
}

/** The token from an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1] : null;
}
