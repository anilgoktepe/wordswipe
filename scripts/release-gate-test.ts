/**
 * EAS production content gate tests.
 * Run: npm run test:release-gate
 *
 * Covers scripts/eas-release-gate.cjs (decideGate / runGate: which EAS build
 * profiles are gated, fail-closed on every doubt) and scripts/lib/releaseContent.ts
 * (evaluateRelease: the pure decision behind validate:release-content).  The
 * fixture cases never depend on the real content's blockers staying open.
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

import { evaluateRelease } from './lib/releaseContent';
import { offeredPacks, releaseBlockers, resetRegistry } from '../src/content/registry';
import { CORE } from '../src/content/core';
import { CORE_EXAMPLES_CLAUDE_DOCUMENTED, CORE_EXAMPLES_UNKNOWN, CORE_NGSL_LEMMAS } from '../src/content/coreMeta.generated';
import { TR_PACK } from '../src/content/packs/tr';
import type { CoreContent, LanguagePack } from '../src/content/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const gate = require('./eas-release-gate.cjs') as {
  decideGate: (env: Record<string, string | undefined>) => { action: 'skip-local' | 'skip-profile' | 'check'; reason: string };
  runGate: (opts: { env: Record<string, string | undefined>; spawn: (cmd: string, args: string[], opts: Record<string, unknown>) => any; log?: (m: string) => void }) => number;
  SKIP_PROFILES: string[];
};

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
  try { fn(); passed++; }
  catch (e) { failed++; failures.push(`${name}\n    ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(actual: T, expected: T, label: string): void {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${label}: expected ${b}, got ${a}`);
}
function ok(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const ROOT = path.join(__dirname, '..');
const action = (env: Record<string, string | undefined>) => gate.decideGate(env).action;

// ═══ A. decideGate ═══════════════════════════════════════════════════════════

test('A1 outside EAS the gate skips, whatever the profile variable says', () => {
  eq(action({}), 'skip-local', 'empty env');
  eq(action({ EAS_BUILD_PROFILE: 'production' }), 'skip-local', 'profile without EAS_BUILD');
  eq(action({ EAS_BUILD: 'false', EAS_BUILD_PROFILE: 'production' }), 'skip-local', 'EAS_BUILD=false');
  eq(action({ EAS_BUILD: '', EAS_BUILD_PROFILE: 'production' }), 'skip-local', 'EAS_BUILD empty');
  eq(action({ EAS_BUILD: ' ', EAS_BUILD_ID: '', EAS_BUILD_PLATFORM: '', EAS_BUILD_RUNNER: '', EAS_BUILD_PROFILE: 'production' }), 'skip-local', 'only empty EAS markers');
});

test('A1b any EAS marker means EAS (fail toward checking)', () => {
  for (const v of ['true', 'TRUE', ' True ', '1', ' 1']) {
    eq(action({ EAS_BUILD: v, EAS_BUILD_PROFILE: 'production' }), 'check', `EAS_BUILD=${JSON.stringify(v)}`);
  }
  for (const k of ['EAS_BUILD_ID', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_RUNNER']) {
    eq(action({ [k]: 'x', EAS_BUILD_PROFILE: 'production' }), 'check', `${k} set, EAS_BUILD unset`);
    eq(action({ EAS_BUILD: 'false', [k]: 'x', EAS_BUILD_PROFILE: 'production' }), 'check', `${k} set, EAS_BUILD=false`);
  }
  eq(action({ EAS_BUILD_ID: 'x', EAS_BUILD_PROFILE: 'preview' }), 'skip-profile', 'EAS_BUILD_ID + preview');
});

test('A2 development and preview skip the check on EAS', () => {
  for (const p of ['development', 'preview']) {
    eq(action({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: p }), 'skip-profile', p);
  }
});

test('A3 production and testflight (extends production, distribution store) are checked', () => {
  eq(action({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' }), 'check', 'production');
  eq(action({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight' }), 'check', 'testflight');
});

test('A4 any other profile is checked: unknown, empty, missing, odd case or spacing', () => {
  for (const p of ['prod2', '', 'Production', 'PREVIEW', ' preview', 'preview ', 'testflight2', 'staging']) {
    eq(action({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: p }), 'check', JSON.stringify(p));
  }
  eq(action({ EAS_BUILD: 'true' }), 'check', 'profile missing');
});

test('A5 every decision carries a reason and the allowlist is exactly the two non-store profiles', () => {
  for (const env of [{}, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview' }, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' }]) {
    ok(gate.decideGate(env).reason.length > 10, JSON.stringify(env));
  }
  eq([...gate.SKIP_PROFILES].sort(), ['development', 'preview'], 'allowlist');
});

// ═══ B. runGate (spawn injected: no child process in these cases) ═══════════

const EAS_PROD = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' };
function runWith(env: Record<string, string | undefined>, spawnResult: any) {
  const calls: Array<{ cmd: string; args: string[]; opts: Record<string, any> }> = [];
  const logs: string[] = [];
  const code = gate.runGate({
    env,
    spawn: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return spawnResult; },
    log: m => logs.push(m),
  });
  return { code, calls, logs };
}

test('B1 skip paths exit 0, never spawn, and log one line naming the profile', () => {
  for (const env of [{}, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview' }, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' }]) {
    const r = runWith(env, { status: 1 });
    eq([r.code, r.calls.length, r.logs.length], [0, 0, 1], JSON.stringify(env));
  }
  ok(/preview/.test(runWith({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview' }, {}).logs[0]), 'profile in the log line');
});

test('B2 check path runs the validator with npx tsx, no shell, inherited stdio', () => {
  const r = runWith(EAS_PROD, { status: 0 });
  eq(r.calls.length, 1, 'one spawn');
  eq(r.calls[0].cmd, 'npx', 'command');
  ok(r.calls[0].args.includes('tsx') && r.calls[0].args.includes('scripts/validate-release-content.ts'), `args ${JSON.stringify(r.calls[0].args)}`);
  ok(!r.calls[0].opts.shell, 'shell must not be enabled');
  eq(r.calls[0].opts.stdio, 'inherit', 'stdio');
  ok(path.resolve(String(r.calls[0].opts.cwd)) === ROOT, `cwd is the repo root: ${r.calls[0].opts.cwd}`);
});

test('B3 check path: validator exit 0 passes; any non-zero status fails', () => {
  eq(runWith(EAS_PROD, { status: 0 }).code, 0, 'status 0');
  eq(runWith(EAS_PROD, { status: 1 }).code, 1, 'status 1');
  eq(runWith(EAS_PROD, { status: 2 }).code, 1, 'status 2');
  eq(runWith(EAS_PROD, { status: 127 }).code, 1, 'status 127');
});

test('B4 check path is fail-closed on spawn failure, signals and malformed results', () => {
  eq(runWith(EAS_PROD, { status: null, error: new Error('spawn npx ENOENT') }).code, 1, 'spawn error');
  eq(runWith(EAS_PROD, { status: 0, error: new Error('x') }).code, 1, 'error wins over status 0');
  eq(runWith(EAS_PROD, { status: null, signal: 'SIGKILL' }).code, 1, 'killed');
  eq(runWith(EAS_PROD, { status: 0, signal: 'SIGTERM' }).code, 1, 'signal wins over status 0');
  eq(runWith(EAS_PROD, undefined).code, 1, 'no result object');
  eq(runWith(EAS_PROD, {}).code, 1, 'status missing');
  eq(runWith(EAS_PROD, { status: '0' }).code, 1, 'status not a number 0');
});

test('B5 an unknown profile on EAS reaches the validator too', () => {
  const r = runWith({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'weird' }, { status: 1 });
  eq([r.code, r.calls.length], [1, 1], 'weird');
});

test('B6 check path logs the profile and the decision', () => {
  const r = runWith(EAS_PROD, { status: 1 });
  ok(r.logs.some(l => /production/.test(l)) && r.logs.some(l => /check/i.test(l)), JSON.stringify(r.logs));
  ok(r.logs.some(l => /fail|block/i.test(l)), 'failure is stated');
});

test('B7 the CLI itself: local, development and preview exit 0; production, testflight, weird and empty profile run the check', () => {
  const cli = (env: Record<string, string>) => {
    const e = { ...process.env };
    for (const k of ['EAS_BUILD', 'EAS_BUILD_PROFILE', 'EAS_BUILD_ID', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_RUNNER']) delete e[k];
    return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'eas-release-gate.cjs')], { cwd: ROOT, encoding: 'utf8', env: Object.assign(e, env) });
  };
  eq(cli({}).status, 0, 'unset');
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'preview' }).status, 0, 'preview');
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' }).status, 0, 'development');
  const real = evaluateRelease(offeredPacks(), CORE).ok ? 0 : 1;
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' }).status, real, 'production follows the real content verdict');
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'testflight' }).status, real, 'testflight follows the real content verdict');
  eq(cli({ EAS_BUILD: 'TRUE', EAS_BUILD_PROFILE: 'production' }).status, real, 'EAS_BUILD=TRUE production');
  eq(cli({ EAS_BUILD_ID: 'x', EAS_BUILD_PROFILE: 'production' }).status, real, 'EAS_BUILD_ID production');
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'weird' }).status, real, 'weird follows the real content verdict');
  eq(cli({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: '' }).status, real, 'empty profile follows the real content verdict');
});

// ═══ C. evaluateRelease on isolated fixtures ═════════════════════════════════

const fixtureCore = (over: Partial<CoreContent> = {}): CoreContent => ({
  coreVersion: 'fx.1',
  source: { name: 'Fixture core', licence: 'CC0-1.0', licenceStatus: 'verified' },
  senses: [
    { id: 1, senseId: 's1', lemma: 'book', level: 'easy', example: 'I read a book.' },
    { id: 2, senseId: 's2', lemma: 'water', level: 'easy', example: 'I drink water.' },
  ],
  ...over,
});
const fixturePack = (over: Record<string, unknown> = {}): LanguagePack => ({
  format: 1,
  lang: 'es',
  packVersion: 'es-fx.1',
  coreVersion: 'fx.1',
  status: 'verified',
  source: { name: 'Fixture pack', licence: 'CC0-1.0', licenceStatus: 'verified' },
  translations: [
    { senseId: 's1', meaning: 'libro' },
    { senseId: 's2', meaning: 'agua' },
  ],
  ...over,
} as LanguagePack);

test('C1 a verified pack, verified core licence, full coverage and a valid report is ok', () => {
  const r = evaluateRelease([fixturePack()], fixtureCore());
  eq(r, { ok: true, blockers: [] }, 'result');
});

test('C2 each blocker kind makes it not ok and is named', () => {
  const cases: Array<[string, ReturnType<typeof evaluateRelease>, RegExp]> = [
    ['core licence unverified', evaluateRelease([fixturePack()], fixtureCore({ source: { name: 'c', licence: null, licenceStatus: 'unverified' } })), /core.*licen[cs]e/i],
    ['pack not verified', evaluateRelease([fixturePack({ status: 'reviewed' })], fixtureCore()), /es: status reviewed/],
    ['prototype pack', evaluateRelease([fixturePack({ status: 'prototype' })], fixtureCore()), /es: status prototype/],
    ['pack licence unverified', evaluateRelease([fixturePack({ source: { name: 'p', licence: null, licenceStatus: 'unverified' } })], fixtureCore()), /es: pack licence not verified/],
    ['partial coverage', evaluateRelease([fixturePack({ translations: [{ senseId: 's1', meaning: 'libro' }] })], fixtureCore()), /es: coverage 0\.5/],
    ['invalid pack', evaluateRelease([fixturePack({ translations: [{ senseId: 's1', meaning: '' }, { senseId: 's2', meaning: 'agua' }] })], fixtureCore()), /es: pack does not validate/],
    ['pack for another core', evaluateRelease([fixturePack({ coreVersion: 'other' })], fixtureCore()), /es: pack does not validate/],
    ['no pack at all', evaluateRelease([], fixtureCore()), /no meaning language/],
  ];
  for (const [label, r, re] of cases) {
    eq(r.ok, false, `${label}: ok`);
    ok(r.blockers.some(b => re.test(b)), `${label}: ${JSON.stringify(r.blockers)}`);
  }
});

test('C3 one bad pack among good ones still blocks, and only it is named', () => {
  const good = fixturePack();
  const bad = fixturePack({ lang: 'fr', status: 'reviewed' });
  const r = evaluateRelease([good, bad], fixtureCore());
  eq(r.ok, false, 'ok');
  ok(r.blockers.length > 0 && r.blockers.every(b => /^fr\b/.test(b)), JSON.stringify(r.blockers));
});

test('C4 the core licence is reported once, however many packs there are', () => {
  const core = fixtureCore({ source: { name: 'c', licence: null, licenceStatus: 'unverified' } });
  const r = evaluateRelease([fixturePack(), fixturePack({ lang: 'fr' })], core);
  eq(r.blockers.filter(b => /core/i.test(b)).length, 1, JSON.stringify(r.blockers));
});

test('C5 ok is exactly "no blockers"', () => {
  for (const r of [evaluateRelease([fixturePack()], fixtureCore()), evaluateRelease([], fixtureCore())]) {
    eq(r.ok, r.blockers.length === 0, JSON.stringify(r));
  }
});

test('C6 evaluateRelease does not mutate its inputs', () => {
  const pack = fixturePack(), core = fixtureCore();
  const before = JSON.stringify([pack, core]);
  evaluateRelease([pack], core);
  eq(JSON.stringify([pack, core]), before, 'inputs');
});

// ═══ D. The real repository (shape only: blockers may legitimately close) ════

test('D1 the real registry gives a boolean verdict and a blocker list that agrees with it', () => {
  resetRegistry();
  const r = evaluateRelease(offeredPacks(), CORE);
  eq(typeof r.ok, 'boolean', 'ok is a boolean');
  ok(Array.isArray(r.blockers) && r.blockers.every(b => typeof b === 'string' && b.length > 0), 'blockers are strings');
  eq(r.ok, r.blockers.length === 0, 'ok agrees with the list');
});

test('D2 on the built-in registry evaluateRelease lists what releaseBlockers lists (no drift)', () => {
  resetRegistry();
  eq([...evaluateRelease(offeredPacks(), CORE).blockers].sort(), [...releaseBlockers()].sort(), 'blockers');
});

test('D3 validate:release-content exits 0 exactly when evaluateRelease is ok, and prints every blocker', () => {
  resetRegistry();
  const expected = evaluateRelease(offeredPacks(), CORE);
  const r = spawnSync(path.join(ROOT, 'node_modules', '.bin', 'tsx'), [path.join(ROOT, 'scripts', 'validate-release-content.ts')], { cwd: ROOT, encoding: 'utf8' });
  eq(r.status, expected.ok ? 0 : 1, `exit code (stderr: ${r.stderr})`);
  for (const b of expected.blockers) ok(r.stdout.includes(b), `stdout lists "${b}"`);
});

// ═══ E. Runtime provenance text does not go stale ═══════════════════════════════

test('E1 the Turkish runtime pack states the same source as its authoring meta.json, licence still unverified', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'packs', 'tr', 'meta.json'), 'utf8'));
  eq(TR_PACK.source, { name: meta.source.name, licence: meta.source.licence, licenceStatus: meta.source.licenceStatus }, 'source');
  eq(TR_PACK.source.licenceStatus, 'unverified', 'licence status');
  eq(TR_PACK.status, 'prototype', 'status');
});

test('E2 the core source names the documented provenance, not "origin not documented", and stays unverified', () => {
  const n = CORE.source.name;
  ok(!/origin not documented/i.test(n), n);
  ok(n.includes(`NGSL 1.2 for ${CORE_NGSL_LEMMAS} lemmas`) && /editorial/i.test(n), `word selection: ${n}`);
  ok(/Claude Sonnet 4\.6/.test(n) && n.includes(`for ${CORE_EXAMPLES_CLAUDE_DOCUMENTED} rows`) && n.includes(`${CORE_EXAMPLES_UNKNOWN} of undocumented origin`), `examples: ${n}`);
  eq(CORE.source.licenceStatus, 'unverified', 'licence status');
});

// ═══ Summary ═══════════════════════════════════════════════════════════════════

console.log(`\nRelease gate tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
