/**
 * Test-only shim: resolves `react-native` to a minimal stand-in so pure
 * service modules (detailedAnalysisService → apiConfig → Platform) can be
 * imported under Node by the `scripts/` suites.  Loaded with
 * `tsx --require ./scripts/support/react-native-shim.cjs …`.
 *
 * Only `Platform` is provided — the one react-native export the service
 * layer touches.  Anything else imported through this shim is undefined,
 * so a test that needs real native behaviour fails loudly instead of
 * silently passing.
 */
const Module = require('module');

const shim = { Platform: { OS: 'ios', select: (o) => (o.ios !== undefined ? o.ios : o.default) } };
const SHIM_ID = require.resolve('./react-native-shim.cjs') + '#react-native';

const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'react-native' ? SHIM_ID : resolve.call(this, request, ...rest);
};
require.cache[SHIM_ID] = { id: SHIM_ID, filename: SHIM_ID, loaded: true, exports: shim };
