/**
 * Test-only preload for a spawned server.ts (NODE_OPTIONS=--require …).
 *
 * Every fetch to a host other than loopback is refused and reported on
 * stderr as `EXTERNAL_FETCH_BLOCKED <host>`, so a suite can assert that the
 * server made no automatic request to the internet (e.g. the public
 * LanguageTool API) and can never reach one by accident.  Loopback fakes
 * (model, LanguageTool, App Store) keep working.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const realFetch = globalThis.fetch;

globalThis.fetch = async function guardedFetch(input, init) {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  let host = '?';
  try { host = new URL(raw).hostname; } catch { /* unparseable → refused below */ }
  if (!LOOPBACK.has(host)) {
    process.stderr.write(`EXTERNAL_FETCH_BLOCKED ${host}\n`);
    throw new TypeError('external fetch blocked by the test guard');
  }
  return realFetch(input, init);
};
