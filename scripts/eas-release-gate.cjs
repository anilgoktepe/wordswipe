/**
 * EAS production content gate.  Wired as the npm hook "eas-build-post-install",
 * which EAS runs on every build profile.
 *
 * Plain CommonJS on purpose: the skip paths (local installs, development,
 * preview, testflight) need nothing but Node, so they never depend on tsx or
 * on devDependencies being installed.  Only a gated profile starts the real
 * check, `scripts/validate-release-content.ts`, which exits 1 while the
 * content cannot ship commercially.
 *
 * Fail-closed: on EAS, every profile that is not on the allowlist is checked,
 * and any doubt about the check (non-zero exit, failed spawn, signal) fails.
 */

const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// Profiles that never ship to the public.  `testflight` is a store build for
// testers; whether it should be gated too is an open product decision.
const SKIP_PROFILES = ['development', 'preview', 'testflight'];

function decideGate(env) {
  if (env.EAS_BUILD !== 'true') {
    return { action: 'skip-local', reason: 'not an EAS build (EAS_BUILD is not "true")' };
  }
  const profile = env.EAS_BUILD_PROFILE ?? '';
  if (SKIP_PROFILES.includes(profile)) {
    return { action: 'skip-profile', reason: `profile "${profile}" is not release content` };
  }
  return { action: 'check', reason: `profile ${JSON.stringify(profile)} is not on the skip list` };
}

function runGate({ env, spawn, log }) {
  const say = log ?? (m => console.log(m));
  const profile = env.EAS_BUILD_PROFILE ?? '';
  const d = decideGate(env);
  if (d.action !== 'check') {
    say(`[release-gate] ${d.action}: ${d.reason}`);
    return 0;
  }
  say(`[release-gate] check: profile=${JSON.stringify(profile)}; ${d.reason}; running validate-release-content`);
  // --no-install: never fetch a tool at build time; a missing tsx fails the gate.
  const r = spawn('npx', ['--no-install', 'tsx', 'scripts/validate-release-content.ts'], { cwd: ROOT, stdio: 'inherit', shell: false });
  if (!r || r.error || r.signal || r.status !== 0) {
    const why = !r ? 'no result' : r.error ? `could not run: ${r.error.message}` : r.signal ? `killed by ${r.signal}` : `exit ${r.status}`;
    say(`[release-gate] FAIL: ${why}. Build refused (fail-closed); close the release blockers or fix the check.`);
    return 1;
  }
  say('[release-gate] pass: no release blockers.');
  return 0;
}

module.exports = { decideGate, runGate, SKIP_PROFILES };

if (require.main === module) {
  process.exit(runGate({ env: process.env, spawn: spawnSync }));
}
