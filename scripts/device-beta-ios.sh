#!/usr/bin/env bash
# scripts/device-beta-ios.sh — reproducible native iOS build for the device beta
# (docs/device-beta.md).  Real AdMob App ID, Google demo ad units, no backend.
#
#   scripts/device-beta-ios.sh prepare          expo prebuild --clean + pod install
#   scripts/device-beta-ios.sh build --unsigned Release build for checking (no signing)
#   scripts/device-beta-ios.sh build            Release build signed for the team in
#                                               app.json (Xcode must hold that account)
#   scripts/device-beta-ios.sh build --device <udid>
#                                               the same, for that connected iPhone; it
#                                               registers the device with the team (needed
#                                               while the team has no device)
#   scripts/device-beta-ios.sh verify           check the last build's app and bundle
#
# Every step runs in a clean environment (env -i) with dotenv loading off, so
# no .env file and no exported EXPO_PUBLIC_API_URL / ad mode can leak into the
# native config or the JS bundle.  `prepare` regenerates ios/ — it refuses to
# replace an ios/ it did not create (the main checkout keeps a hand-made one).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$ROOT/ios"
MARK="$IOS/.device-beta"
BUILD="$IOS/build"
APP_ID_IOS='ca-app-pub-6314763035298663~7899037162'
# Prebuild derives the Xcode project name from the app name, and SDK 58
# derives it differently from SDK 55 (WordSwipeIngilizceOgren vs
# WordSwipengilizceren), so read it from the one workspace in ios/.
scheme() {
  local ws=("$IOS"/*.xcworkspace)
  [[ ${#ws[@]} -eq 1 && -d "${ws[0]}" ]] || { echo "expected exactly one .xcworkspace in ios/" >&2; exit 1; }
  basename "${ws[0]}" .xcworkspace
}

clean_env() {
  env -i HOME="$HOME" PATH="$PATH" LANG=en_US.UTF-8 TERM=dumb \
    EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_AD_MODE=test \
    ADMOB_APP_ID_IOS="$APP_ID_IOS" "$@"
}

prepare() {
  if [[ -d "$IOS" && ! -f "$MARK" ]]; then
    echo "ios/ exists and was not made by this script; not replacing it." >&2
    exit 1
  fi
  local node_bin
  node_bin="$(command -v node)" || { echo "node not found on PATH" >&2; exit 1; }
  cd "$ROOT"
  # The marker comes first: a prebuild that fails after clearing ios/ must not
  # lock out its own re-run.
  mkdir -p "$IOS" && touch "$MARK"
  clean_env npx expo prebuild --platform ios --clean --no-install
  touch "$MARK"
  # Xcode's script phases (also when building from the Xcode app, whose
  # environment we do not control) source this file after .xcode.env.
  cat > "$IOS/.xcode.env.local" <<EOF
# Written by scripts/device-beta-ios.sh: device beta bundle settings.
export NODE_BINARY="$node_bin"
export EXPO_NO_DOTENV=1
export EXPO_PUBLIC_AD_MODE=test
export ADMOB_APP_ID_IOS='$APP_ID_IOS'
unset EXPO_PUBLIC_API_URL
EOF
  (cd "$IOS" && clean_env pod install)
}

build() {
  [[ -f "$MARK" ]] || { echo "run prepare first" >&2; exit 1; }
  # Signing may create a certificate / profile and register the device in the
  # Apple account, so it runs only for a bare `build` or `build --device
  # <udid>`; any other argument is refused rather than read as "signed".
  local sign dest='generic/platform=iOS'
  case "${1:-}" in
    '')         sign=(-allowProvisioningUpdates -allowProvisioningDeviceRegistration) ;;
    --unsigned) sign=(CODE_SIGNING_ALLOWED=NO) ;;
    --device)
      [[ "${2:-}" =~ ^[0-9A-Fa-f-]{20,}$ ]] || { echo "build --device: give the iPhone's UDID (xcrun devicectl list devices)" >&2; exit 2; }
      sign=(-allowProvisioningUpdates -allowProvisioningDeviceRegistration)
      dest="platform=iOS,id=$2" ;;
    *) echo "build: unknown argument '$1' (only --unsigned or --device <udid>)" >&2; exit 2 ;;
  esac
  local SCHEME; SCHEME="$(scheme)"
  cd "$IOS"
  clean_env xcodebuild -workspace "$SCHEME.xcworkspace" -scheme "$SCHEME" \
    -configuration Release -destination "$dest" \
    -derivedDataPath "$BUILD" "${sign[@]}" build
  echo "app: $BUILD/Build/Products/Release-iphoneos/$SCHEME.app"
}

verify() {
  local SCHEME; SCHEME="$(scheme)"
  local products="$BUILD/Build/Products/Release-iphoneos"
  local app="$products/$SCHEME.app" js="$products/main.jsbundle" fail=0
  local plist="$app/Info.plist"
  [[ -f "$plist" && -f "$js" && -f "$app/main.jsbundle" ]] || { echo "no build to verify" >&2; exit 1; }
  pl() { /usr/libexec/PlistBuddy -c "Print :$1" "$plist" 2>/dev/null || true; }
  ok() { if eval "$2"; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

  ok "bundle id com.anilgoktepe.wordswipe"  '[[ "$(pl CFBundleIdentifier)" == com.anilgoktepe.wordswipe ]]'
  ok "real AdMob App ID"                    '[[ "$(pl GADApplicationIdentifier)" == "$APP_ID_IOS" ]]'
  ok "ATT usage description"                '[[ -n "$(pl NSUserTrackingUsageDescription)" ]]'
  ok "minimum iOS 16.4 (Expo SDK 58)"       '[[ "$(pl MinimumOSVersion)" == 16.4 ]]'
  # iOS 27 refuses to launch an app built with its SDK unless it adopts the
  # scene life cycle; Expo SDK 58 ships the SceneDelegate.
  ok "UIScene: Expo SceneDelegate, one scene" '[[ "$(pl UIApplicationSceneManifest:UISceneConfigurations:UIWindowSceneSessionRoleApplication:0:UISceneDelegateClassName)" == "$SCHEME.SceneDelegate" && "$(pl UIApplicationSceneManifest:UIApplicationSupportsMultipleScenes)" == false ]]'
  # expo-audio's config plugin is deliberately not used: it would add these.
  ok "no microphone usage, no background modes" '[[ -z "$(pl NSMicrophoneUsageDescription)$(pl UIBackgroundModes)" ]]'
  ok "no removed legacy keys"               '[[ -z "$(pl NSUserNotificationsUsageDescription)$(pl NSLocalNetworkUsageDescription)" ]]'
  ok "privacy manifest in the app"          '[[ -f "$app/PrivacyInfo.xcprivacy" ]]'
  # SDK 58's splash plugin needs explicit options (app.json); without them the
  # launch screen has no image and no brand colour.
  local car; car="$(xcrun assetutil --info "$app/Assets.car" 2>/dev/null)" || car=''
  ok "launch screen: splash image and colour compiled" '[[ "$car" == *\"SplashScreenLegacy\"* && "$car" == *\"SplashScreenBackground\"* ]]'
  ok "JS bundle is Hermes bytecode"         '[[ "$(head -c 4 "$app/main.jsbundle" | xxd -p)" == c61fbc03 ]]'
  # The JS bundle before Hermes compilation (not minified): EXPO_PUBLIC_*
  # values are inlined at bundle time, an unset one as `undefined`.
  ok "release bundle (__DEV__ false)"       'grep -qF "var _isDev = false;" "$js"'
  ok "ad mode inlined as \"test\""         'grep -qF "resolveAdMode)(\"test\", false)" "$js"'
  ok "no backend URL (envUrl undefined)"    'grep -qF "envUrl: undefined," "$js"'
  ok "no hosted backend address"            '! grep -qiE "[a-z0-9-]+\.(up\.railway\.app|onrender\.com|herokuapp\.com|vercel\.app|fly\.dev)" "$js"'
  # Read first, then judge: a codesign or grep error must not read as "absent".
  if codesign -d "$app" >/dev/null 2>&1; then
    local ents
    ents="$(codesign -d --entitlements - --xml "$app" 2>/dev/null)" || ents=''
    ok "signed entitlements readable"            '[[ "$ents" == *application-identifier* ]]'
    ok "signed entitlements: no aps-environment" '[[ -n "$ents" && "$ents" != *aps-environment* ]]'
  else
    local ef="$IOS/$SCHEME/$SCHEME.entitlements" ents=''
    [[ -f "$ef" ]] && ents="$(cat "$ef")"
    ok "unsigned: entitlements file, no aps-environment" '[[ -n "$ents" && "$ents" != *aps-environment* ]]'
  fi
  return $fail
}

case "${1:-}" in
  prepare) prepare ;;
  build)   build "${2:-}" "${3:-}" ;;
  verify)  verify ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
