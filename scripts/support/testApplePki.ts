/**
 * scripts/support/testApplePki.ts
 *
 * A throwaway certificate chain shaped like the App Store's (root → intermediate
 * with Apple's WWDR marker OID → leaf with the App Store signing OID), generated
 * with the openssl CLI into a fresh temp directory on every run.  No private
 * key is ever committed.
 *
 * The server trusts this root ONLY in its test mode (NODE_ENV=test, not on
 * Railway, APPLE_TEST_ROOT_CA_FILE set — see backend/env.ts).  The suites also
 * prove the opposite: in production mode the same JWS is rejected.
 *
 * Variants for negative tests:
 *   evil       — an identical-looking chain under a root the server does not trust
 *   noLeafOid  — a leaf without 1.2.840.113635.100.6.11.1 under the trusted chain
 *   forgedIntermediate — [leaf, intermediate, TRUSTED root] where the
 *                intermediate names the trusted root as issuer (same DN, same key
 *                identifier) but was signed by another key
 *   forgedLeaf — [leaf, TRUSTED intermediate, TRUSTED root] where the leaf names
 *                the trusted intermediate as issuer but was signed by another key
 *   nonCaIntermediate — the trusted root signed an intermediate that is not a CA
 *   caLeaf     — the trusted intermediate signed a leaf that is a CA
 *
 * The two forged chains only fail on the signature check itself: subject /
 * issuer names and key identifiers all match.  The CA sections therefore pin
 * their subjectKeyIdentifier, so a look-alike CA can carry the real one's.
 */

import { execFileSync } from 'child_process';
import { sign as cryptoSign, createPrivateKey, generateKeyPairSync, KeyObject, X509Certificate } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const EXT_CNF = `[req]
distinguished_name=dn
[dn]
[root]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=A0:A1:A2:A3:A4:A5:A6:A7:A8:A9:AA:AB:AC:AD:AE:AF:B0:B1:B2:B3
[inter]
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=C0:C1:C2:C3:C4:C5:C6:C7:C8:C9:CA:CB:CC:CD:CE:CF:D0:D1:D2:D3
1.2.840.113635.100.6.2.1=ASN1:NULL
[leaf]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
1.2.840.113635.100.6.11.1=ASN1:NULL
[plainleaf]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
[nocainter]
basicConstraints=critical,CA:FALSE
keyUsage=critical,keyCertSign,cRLSign,digitalSignature
1.2.840.113635.100.6.2.1=ASN1:NULL
[caleaf]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,digitalSignature
1.2.840.113635.100.6.11.1=ASN1:NULL
`;

export interface Chain { x5c: string[]; leafKey: KeyObject }

export interface TestPki {
  dir: string;
  rootPemFile: string;
  rootDer: Buffer;
  good: Chain;
  evil: Chain;
  noLeafOid: Chain;
  forgedIntermediate: Chain;
  forgedLeaf: Chain;
  nonCaIntermediate: Chain;
  caLeaf: Chain;
}

function ossl(dir: string, args: string[]): void {
  execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
}

function der(dir: string, pemFile: string): string {
  return new X509Certificate(fs.readFileSync(path.join(dir, pemFile))).raw.toString('base64');
}

/** A self-signed CA; `cn` lets a look-alike copy another CA's subject. */
function makeRoot(dir: string, name: string, cn = name, ext = 'root'): void {
  ossl(dir, ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`]);
  ossl(dir, ['req', '-new', '-x509', '-key', `${name}.key`, '-subj', `/CN=WordSwipe TEST ${cn}`,
    '-days', '3650', '-config', 'ext.cnf', '-extensions', ext, '-out', `${name}.pem`]);
}

function issue(dir: string, name: string, caName: string, ext: string): void {
  ossl(dir, ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`]);
  ossl(dir, ['req', '-new', '-key', `${name}.key`, '-subj', `/CN=WordSwipe TEST ${name}`, '-config', 'ext.cnf', '-out', `${name}.csr`]);
  ossl(dir, ['x509', '-req', '-in', `${name}.csr`, '-CA', `${caName}.pem`, '-CAkey', `${caName}.key`,
    '-set_serial', String(Date.now() % 1e9 + Math.floor(Math.random() * 1e6)),
    '-days', '3650', '-extfile', 'ext.cnf', '-extensions', ext, '-out', `${name}.pem`]);
}

function chain(dir: string, leaf: string, inter: string, root: string): Chain {
  return {
    x5c: [der(dir, `${leaf}.pem`), der(dir, `${inter}.pem`), der(dir, `${root}.pem`)],
    leafKey: createPrivateKey(fs.readFileSync(path.join(dir, `${leaf}.key`))),
  };
}

export function createTestPki(): TestPki {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-apple-pki-'));
  fs.writeFileSync(path.join(dir, 'ext.cnf'), EXT_CNF);

  makeRoot(dir, 'root');
  issue(dir, 'inter', 'root', 'inter');
  issue(dir, 'leaf', 'inter', 'leaf');
  issue(dir, 'plainleaf', 'inter', 'plainleaf');
  issue(dir, 'nocainter', 'root', 'nocainter');
  issue(dir, 'nocainterleaf', 'nocainter', 'leaf');
  issue(dir, 'caleaf', 'inter', 'caleaf');

  makeRoot(dir, 'evilroot');
  issue(dir, 'evilinter', 'evilroot', 'inter');
  issue(dir, 'evilleaf', 'evilinter', 'leaf');

  // Look-alikes of the trusted root and intermediate (same DN and key id, other key).
  makeRoot(dir, 'fakeroot', 'root');
  issue(dir, 'forgedinter', 'fakeroot', 'inter');
  issue(dir, 'forgedinterleaf', 'forgedinter', 'leaf');
  makeRoot(dir, 'fakeinter', 'inter', 'inter');
  issue(dir, 'forgedleaf', 'fakeinter', 'leaf');

  return {
    dir,
    rootPemFile: path.join(dir, 'root.pem'),
    rootDer: new X509Certificate(fs.readFileSync(path.join(dir, 'root.pem'))).raw,
    good:      chain(dir, 'leaf', 'inter', 'root'),
    evil:      chain(dir, 'evilleaf', 'evilinter', 'evilroot'),
    noLeafOid: chain(dir, 'plainleaf', 'inter', 'root'),
    forgedIntermediate: chain(dir, 'forgedinterleaf', 'forgedinter', 'root'),
    forgedLeaf:         chain(dir, 'forgedleaf', 'inter', 'root'),
    nonCaIntermediate:  chain(dir, 'nocainterleaf', 'nocainter', 'root'),
    caLeaf:             chain(dir, 'caleaf', 'inter', 'root'),
  };
}

const b64u = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** Compact JWS signed ES256 with the chain's leaf key. */
export function signJws(c: Chain, payload: Record<string, unknown>, header: Record<string, unknown> = {}): string {
  const h = b64u({ alg: 'ES256', x5c: c.x5c, ...header });
  const p = b64u(payload);
  const sig = cryptoSign('sha256', Buffer.from(`${h}.${p}`), { key: c.leafKey, dsaEncoding: 'ieee-p1363' });
  return `${h}.${p}.${sig.toString('base64url')}`;
}

// ─── App Store payload builders ───────────────────────────────────────────────

export const TEST_BUNDLE_ID = 'com.anilgoktepe.wordswipe';
export const MONTHLY = 'com.wordswipe.premium.monthly';
export const YEARLY  = 'com.wordswipe.premium.yearly';

export function txPayload(o: {
  otid: string; tid?: string; productId?: string; bundleId?: string; environment?: string;
  expiresDate: number; signedDate?: number; revocationDate?: number; type?: string;
}): Record<string, unknown> {
  const now = Date.now();
  return {
    transactionId:         o.tid ?? `${o.otid}1`,
    originalTransactionId: o.otid,
    bundleId:              o.bundleId ?? TEST_BUNDLE_ID,
    productId:             o.productId ?? MONTHLY,
    purchaseDate:          now - 86_400_000,
    originalPurchaseDate:  now - 86_400_000,
    expiresDate:           o.expiresDate,
    type:                  o.type ?? 'Auto-Renewable Subscription',
    inAppOwnershipType:    'PURCHASED',
    signedDate:            o.signedDate ?? now,
    environment:           o.environment ?? 'Production',
    ...(o.revocationDate ? { revocationDate: o.revocationDate, revocationReason: 0 } : {}),
  };
}

export function renewalPayload(o: {
  otid: string; productId?: string; environment?: string; autoRenewStatus?: 0 | 1;
  gracePeriodExpiresDate?: number; signedDate?: number;
}): Record<string, unknown> {
  return {
    originalTransactionId: o.otid,
    autoRenewProductId:    o.productId ?? MONTHLY,
    productId:             o.productId ?? MONTHLY,
    autoRenewStatus:       o.autoRenewStatus ?? 1,
    signedDate:            o.signedDate ?? Date.now(),
    environment:           o.environment ?? 'Production',
    ...(o.gracePeriodExpiresDate ? { gracePeriodExpiresDate: o.gracePeriodExpiresDate, isInBillingRetryPeriod: true } : {}),
  };
}

/** A P-256 key pair standing in for the App Store Connect In-App Purchase key. */
export function makeApiKey(): { privatePem: string; publicKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), publicKey };
}
