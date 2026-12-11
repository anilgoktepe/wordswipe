/**
 * plugins/withIosNativeFixes.js
 *
 * Native iOS settings that `expo prebuild` must reproduce.  ios/ is generated
 * and gitignored, so a hand edit there is lost on the next prebuild and never
 * reaches an EAS build.
 *
 * 1. Pod deployment-target floor.  Xcode 27's iPhoneOS SDK accepts deployment
 *    targets from 15.0 (SDKSettings.plist MinimumDeploymentTarget) and fails
 *    the build below it.  Three resource-bundle pod targets still declare
 *    older ones: Google-Mobile-Ads-SDK and GoogleUserMessagingPlatform 12.0,
 *    RNCAsyncStorage 13.4.  Any pod target below the app's deployment target
 *    (15.1, the Expo SDK 55 Podfile default) is raised to it.
 *
 * 2. No push entitlement.  WordSwipe schedules local notifications only: no
 *    push token, no remote notification.  expo-notifications adds
 *    aps-environment unconditionally, which makes signing enable the Push
 *    Notifications capability on the App ID.  Local notifications need no
 *    entitlement.  It must run after expo-notifications' entitlements mod;
 *    for one mod type the plugin listed later in app.json runs first
 *    (@expo/config-plugins withMod: action, then nextMod), so this plugin is
 *    listed BEFORE expo-notifications.
 */
const { withPodfile, withEntitlementsPlist } = require('expo/config-plugins');

const FLOOR = '15.1';
const MARKER = '# WordSwipe: pod deployment-target floor (plugins/withIosNativeFixes.js)';
const RN_POST_INSTALL = /react_native_post_install\([\s\S]*?\n[ \t]*\)\n/;

function addPodDeploymentTargetFloor(podfile) {
  if (podfile.includes(MARKER)) return podfile;
  const match = podfile.match(RN_POST_INSTALL);
  if (!match) {
    throw new Error('withIosNativeFixes: react_native_post_install(...) not found in the Podfile; the deployment-target floor cannot be added');
  }
  const hook = [
    '',
    `    ${MARKER}`,
    '    installer.pods_project.targets.each do |target|',
    '      target.build_configurations.each do |cfg|',
    "        current = cfg.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_f",
    `        if current > 0 && current < ${FLOOR}`,
    `          cfg.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${FLOOR}'`,
    '        end',
    '      end',
    '    end',
    '',
  ].join('\n');
  const at = match.index + match[0].length;
  return podfile.slice(0, at) + hook + podfile.slice(at);
}

function removePushEntitlement(entitlements) {
  const { 'aps-environment': _push, ...rest } = entitlements;
  return rest;
}

const withIosNativeFixes = config => {
  config = withPodfile(config, c => {
    c.modResults.contents = addPodDeploymentTargetFloor(c.modResults.contents);
    return c;
  });
  return withEntitlementsPlist(config, c => {
    c.modResults = removePushEntitlement(c.modResults);
    return c;
  });
};

module.exports = withIosNativeFixes;
module.exports.addPodDeploymentTargetFloor = addPodDeploymentTargetFloor;
module.exports.removePushEntitlement = removePushEntitlement;
