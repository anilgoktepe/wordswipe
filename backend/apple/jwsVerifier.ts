/**
 * backend/apple/jwsVerifier.ts
 *
 * Verifies the App Store's signed data (JWS, compact serialization): signed
 * transactions, signed renewal info and App Store Server Notifications v2.
 * Built on Node's own crypto (OpenSSL), no third-party JOSE or X.509 library.
 *
 * ─── What a valid JWS must satisfy ─────────────────────────────────────────────
 *
 *   1. Three base64url parts; header `alg` is exactly "ES256".
 *   2. Header `x5c` holds exactly three certificates: leaf, intermediate, root.
 *   3. The root is byte-for-byte one of the trusted roots (Apple Root CA - G3 in
 *      every environment; a test root only when the server runs its test mode,
 *      see env.ts).  A chain that merely *looks* like Apple's is rejected.
 *   4. root signed intermediate, intermediate signed leaf (signature checks, not
 *      just name matching); intermediate is a CA, leaf is not.
 *   5. Apple's marker extensions are present: 1.2.840.113635.100.6.2.1 on the
 *      intermediate (Apple WWDR, documented on JWSDecodedHeader) and
 *      1.2.840.113635.100.6.11.1 on the leaf (App Store receipt signing — the
 *      check Apple's own server library makes).  The leaf OID matters: the same
 *      intermediate can issue certificates for other purposes, and only an App
 *      Store signing certificate may vouch for a purchase.
 *   6. The ES256 signature over `header.payload` verifies with the leaf's P-256
 *      key.
 *   7. Every certificate was valid at the payload's `signedDate` (Apple's rule
 *      when no online revocation check is made — a transaction signed months
 *      ago stays verifiable after Apple rotates its leaf).  A `signedDate` in
 *      the future is rejected.
 *
 *   No online (OCSP) certificate-revocation check is made.  Subscription status
 *   in production comes from the App Store Server API over TLS (see
 *   appStoreServerApi.ts), which covers refunds and revocations of purchases.
 */

import { X509Certificate, verify as cryptoVerify } from 'crypto';
import { APPLE_ROOT_CA_G3_PEM, APPLE_ROOT_CA_G3_SHA256 } from './appleRootCa';

export type JwsErrorCode =
  | 'malformed'
  | 'unsupported_alg'
  | 'bad_chain'
  | 'untrusted_root'
  | 'missing_apple_oid'
  | 'bad_signature'
  | 'cert_not_valid_at_signed_date';

export class JwsVerificationError extends Error {
  constructor(public readonly code: JwsErrorCode, message: string) {
    super(message);
    this.name = 'JwsVerificationError';
  }
}

const LEAF_OID         = '1.2.840.113635.100.6.11.1';
const INTERMEDIATE_OID = '1.2.840.113635.100.6.2.1';

/**
 * A signed transaction with its three certificates is ~7 KB.  Below the
 * 32 KB body limit.
 */
export const MAX_JWS_LENGTH = 24_576;
/**
 * A server notification nests a signed transaction and signed renewal info
 * inside its own payload: ~22 KB estimated from Apple-sized certificates.  A
 * notification refused for its size is a REFUND lost, so it gets its own,
 * roomier cap (and its route its own body limit, server.ts).
 */
export const MAX_NOTIFICATION_JWS_LENGTH = 65_536;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const FUTURE_SKEW_MS = 5 * 60 * 1000;

/** The production trust anchor, checked against its pinned fingerprint. */
export function appleRootCaDer(): Buffer {
  const cert = new X509Certificate(APPLE_ROOT_CA_G3_PEM);
  if (cert.fingerprint256 !== APPLE_ROOT_CA_G3_SHA256) {
    throw new Error('Embedded Apple Root CA - G3 does not match its pinned fingerprint');
  }
  return cert.raw;
}

export class AppleJwsVerifier {
  private readonly roots: Buffer[];

  /** @param trustedRootsDer DER certificates; never empty. */
  constructor(trustedRootsDer: Buffer[]) {
    if (trustedRootsDer.length === 0) throw new Error('AppleJwsVerifier needs at least one trusted root');
    this.roots = trustedRootsDer;
  }

  /**
   * Returns the decoded payload of a JWS that passes every check above.
   * @throws {JwsVerificationError} on any failure — callers treat it as "not
   *   signed by the App Store", never as a transient error.
   */
  verify(jws: unknown, now: number = Date.now(), maxLength: number = MAX_JWS_LENGTH): Record<string, unknown> {
    if (typeof jws !== 'string' || jws.length === 0 || jws.length > maxLength) {
      throw new JwsVerificationError('malformed', 'JWS is not a string of acceptable length');
    }
    const parts = jws.split('.');
    if (parts.length !== 3 || !parts.every(p => B64URL_RE.test(p))) {
      throw new JwsVerificationError('malformed', 'JWS is not three base64url parts');
    }
    const [h, p, s] = parts;

    const header = _json(h);
    if (header.alg !== 'ES256') throw new JwsVerificationError('unsupported_alg', 'alg is not ES256');
    const x5c = header.x5c;
    if (!Array.isArray(x5c) || x5c.length !== 3 || !x5c.every(c => typeof c === 'string' && c.length < 8192)) {
      throw new JwsVerificationError('bad_chain', 'x5c must hold exactly three certificates');
    }

    let leaf: X509Certificate, intermediate: X509Certificate, root: X509Certificate;
    try {
      [leaf, intermediate, root] = (x5c as string[]).map(c => new X509Certificate(Buffer.from(c, 'base64')));
    } catch {
      throw new JwsVerificationError('bad_chain', 'x5c holds an unparseable certificate');
    }

    if (!this.roots.some(r => r.equals(root.raw))) {
      throw new JwsVerificationError('untrusted_root', 'chain does not end in a trusted root');
    }
    if (!intermediate.checkIssued(root) || !intermediate.verify(root.publicKey) ||
        !leaf.checkIssued(intermediate) || !leaf.verify(intermediate.publicKey)) {
      throw new JwsVerificationError('bad_chain', 'certificate signatures do not chain to the root');
    }
    if (!intermediate.ca || leaf.ca) {
      throw new JwsVerificationError('bad_chain', 'basic constraints are wrong for the chain position');
    }
    if (!_extensionOids(intermediate.raw).has(INTERMEDIATE_OID) || !_extensionOids(leaf.raw).has(LEAF_OID)) {
      throw new JwsVerificationError('missing_apple_oid', 'certificate lacks the App Store marker extension');
    }

    const key = leaf.publicKey;
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      throw new JwsVerificationError('bad_signature', 'leaf key is not P-256');
    }
    const sig = Buffer.from(s, 'base64url');
    const signatureOk = sig.length === 64 &&
      cryptoVerify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, sig);
    if (!signatureOk) throw new JwsVerificationError('bad_signature', 'ES256 signature does not verify');

    const payload = _json(p);
    const signedDate = payload.signedDate;
    if (typeof signedDate !== 'number' || !Number.isFinite(signedDate) || signedDate <= 0) {
      throw new JwsVerificationError('malformed', 'payload has no signedDate');
    }
    if (signedDate > now + FUTURE_SKEW_MS) {
      throw new JwsVerificationError('malformed', 'signedDate is in the future');
    }
    for (const c of [leaf, intermediate, root]) {
      if (signedDate < Date.parse(c.validFrom) || signedDate > Date.parse(c.validTo)) {
        throw new JwsVerificationError('cert_not_valid_at_signed_date', 'a certificate was not valid when the data was signed');
      }
    }
    return payload;
  }
}

// ─── Internals ────────────────────────────────────────────────────────────────

function _json(part: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new JwsVerificationError('malformed', 'JWS part is not JSON');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new JwsVerificationError('malformed', 'JWS part is not a JSON object');
  }
  return v as Record<string, unknown>;
}

// Minimal DER walk to the extension OIDs of an X.509 certificate:
//   Certificate  ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signature }
//   TBSCertificate ::= SEQUENCE { ..., [3] EXPLICIT Extensions }
//   Extensions   ::= SEQUENCE OF SEQUENCE { extnID OID, critical BOOL?, extnValue }
// Node's X509Certificate exposes no extension list.  Any malformed input
// throws, which the caller turns into a rejection.

interface Tlv { tag: number; start: number; end: number }   // content bounds

function _tlv(buf: Buffer, pos: number, limit: number): Tlv & { next: number } {
  if (pos + 2 > limit) throw new Error('DER: truncated');
  const tag = buf[pos];
  let len = buf[pos + 1];
  let start = pos + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || start + n > limit) throw new Error('DER: bad length');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[start + i];
    start += n;
  }
  const end = start + len;
  if (end > limit) throw new Error('DER: length past end');
  return { tag, start, end, next: end };
}

function _children(buf: Buffer, parent: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let pos = parent.start; pos < parent.end;) {
    const t = _tlv(buf, pos, parent.end);
    out.push(t);
    pos = t.next;
  }
  return out;
}

function _oid(buf: Buffer, t: Tlv): string {
  if (t.tag !== 0x06 || t.end <= t.start) throw new Error('DER: not an OID');
  const first = buf[t.start];
  const arcs = [Math.min(2, Math.floor(first / 40)), first >= 80 ? first - 80 : first % 40];
  let v = 0;
  for (let i = t.start + 1; i < t.end; i++) {
    v = v * 128 + (buf[i] & 0x7f);
    if (!(buf[i] & 0x80)) { arcs.push(v); v = 0; }
  }
  return arcs.join('.');
}

function _extensionOids(der: Buffer): Set<string> {
  try {
    const cert = _tlv(der, 0, der.length);
    if (cert.tag !== 0x30) throw new Error('DER: certificate is not a SEQUENCE');
    const tbs = _children(der, cert)[0];
    if (!tbs || tbs.tag !== 0x30) throw new Error('DER: no TBSCertificate');
    const extsWrapper = _children(der, tbs).find(t => t.tag === 0xa3);
    const oids = new Set<string>();
    if (!extsWrapper) return oids;
    const exts = _children(der, extsWrapper)[0];
    if (!exts || exts.tag !== 0x30) throw new Error('DER: bad Extensions');
    for (const ext of _children(der, exts)) {
      if (ext.tag !== 0x30) throw new Error('DER: bad Extension');
      oids.add(_oid(der, _children(der, ext)[0]));
    }
    return oids;
  } catch {
    throw new JwsVerificationError('bad_chain', 'certificate extensions are malformed');
  }
}
