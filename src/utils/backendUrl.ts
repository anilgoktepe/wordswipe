/**
 * src/utils/backendUrl.ts — which backend the app talks to, if any.
 *
 * Pure (no react-native import) so scripts/ad-policy-test.ts runs it under
 * Node; config/apiConfig.ts feeds it the build's values.
 *
 *   EXPO_PUBLIC_API_URL set  → that URL, in every build.
 *   unset, development build → the local Express backend (localhost on the
 *                              iOS Simulator, 10.0.2.2 on the Android emulator).
 *   unset, release build     → no backend: '' — never localhost and never an
 *                              old deployment.  Every backend feature then
 *                              answers "unavailable" without a request; the
 *                              device test build runs this way.
 *
 * EAS release builds (testflight, production) cannot be unset: app.config.js
 * fails them without a public https EXPO_PUBLIC_API_URL.
 */
export function resolveApiBaseUrl(s: { envUrl: string | undefined; isDev: boolean; platform: string }): string {
  const url = (s.envUrl ?? '').trim();
  if (url) return url;
  if (!s.isDev) return '';
  return s.platform === 'ios' ? 'http://localhost:8787' : 'http://10.0.2.2:8787';
}
