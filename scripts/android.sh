#!/usr/bin/env bash
# Builds the Android app on this computer: development builds (installed over USB) and releases.
#
#   scripts/android.sh build     regenerate android/ from app.json, then compile the app
#   scripts/android.sh install   install the last build on the USB phone, then run `usb`
#   scripts/android.sh usb       let the USB phone reach Expo (8081) and local Supabase (54321)
#   scripts/android.sh release   build the signed release APK (hosted Supabase) into dist/
#
# Release signing reads ~/.android-release/household-tracker/signing.properties (override with
# SIGNING_PROPERTIES). Bump expo.android.versionCode in app.json before each release you share.
#
# JAVA_HOME and ANDROID_HOME default to where they were installed for this project.
# ARCH defaults to arm64-v8a (current phones); building for one architecture is much faster.
set -euo pipefail

cd "$(dirname "$0")/.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
if [[ -z "${JAVA_HOME:-}" ]]; then
  JAVA_HOME="$(ls -d "$HOME"/.local/jdk/jdk-17*/ 2>/dev/null | head -1)"
  export JAVA_HOME="${JAVA_HOME%/}"
fi
export PATH="$ANDROID_HOME/platform-tools:$PATH"
# Some networks have broken IPv6; Node and Java then hang trying it.
export NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first"
# Drop and retry stalled downloads instead of waiting forever.
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:-} -Djava.net.preferIPv4Stack=true \
  -Dorg.gradle.internal.http.socketTimeout=60000 \
  -Dorg.gradle.internal.http.connectionTimeout=60000 \
  -Dorg.gradle.internal.repository.max.retries=8 \
  -Dorg.gradle.internal.repository.initial.backoff=2000"
ARCH="${ARCH:-arm64-v8a}"
SIGNING_PROPERTIES="${SIGNING_PROPERTIES:-$HOME/.android-release/household-tracker/signing.properties}"
APK=android/app/build/outputs/apk/debug/app-debug.apk

usb() {
  adb reverse tcp:8081 tcp:8081
  adb reverse tcp:54321 tcp:54321
  echo "USB phone can reach Expo (8081) and local Supabase (54321)."
}

case "${1:-}" in
  build)
    [[ -d "$JAVA_HOME" ]] || { echo "Java 17 not found. Set JAVA_HOME." >&2; exit 1; }
    [[ -f google-services.json ]] || { echo "google-services.json is missing (download it from Firebase)." >&2; exit 1; }
    npx expo prebuild -p android --no-install
    (cd android && ./gradlew app:assembleDebug -PreactNativeArchitectures="$ARCH" --console=plain)
    echo "Built $APK"
    ;;
  install)
    [[ -f "$APK" ]] || { echo "No build yet. Run: scripts/android.sh build" >&2; exit 1; }
    adb install -r "$APK"
    usb
    ;;
  usb)
    usb
    ;;
  release)
    [[ -d "$JAVA_HOME" ]] || { echo "Java 17 not found. Set JAVA_HOME." >&2; exit 1; }
    [[ -f google-services.json ]] || { echo "google-services.json is missing (download it from Firebase)." >&2; exit 1; }
    [[ -f .env.production ]] || { echo "Missing .env.production (the hosted project's URL and key)." >&2; exit 1; }
    [[ -f "$SIGNING_PROPERTIES" ]] || { echo "Missing $SIGNING_PROPERTIES (the release key)." >&2; exit 1; }
    prop() { sed -n "s/^$1=//p" "$SIGNING_PROPERTIES"; }
    # .env.local would beat .env.production when bundling, so pass the hosted project under the
    # names src/lib/supabase.ts prefers (no .env file sets them).
    set -a
    # shellcheck disable=SC1091
    source .env.production
    set +a
    export EXPO_PUBLIC_HOSTED_SUPABASE_URL="$EXPO_PUBLIC_SUPABASE_URL"
    export EXPO_PUBLIC_HOSTED_SUPABASE_PUBLISHABLE_KEY="$EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
    VERSION="$(node -p 'require("./app.json").expo.version')"
    CODE="$(node -p 'require("./app.json").expo.android.versionCode')"
    # Release phones may still be 32-bit; debug builds stay arm64-only for speed.
    RELEASE_ARCH="${RELEASE_ARCH:-arm64-v8a,armeabi-v7a}"
    npx expo prebuild -p android --no-install
    # Signing goes in through android/gradle.properties (generated, not in git) for this build
    # only, so the key's password isn't on the command line or left behind.
    PROPS=android/gradle.properties
    cp "$PROPS" "$PROPS.unsigned"
    trap 'mv -f android/gradle.properties.unsigned android/gradle.properties' EXIT
    {
      echo
      echo "android.injected.signing.store.file=$(prop storeFile)"
      echo "android.injected.signing.store.password=$(prop storePassword)"
      echo "android.injected.signing.key.alias=$(prop keyAlias)"
      echo "android.injected.signing.key.password=$(prop keyPassword)"
    } >> "$PROPS"
    (cd android && ./gradlew app:assembleRelease -PreactNativeArchitectures="$RELEASE_ARCH" --console=plain)
    mkdir -p dist
    OUT="dist/household-tracker-$VERSION-$CODE.apk"
    cp android/app/build/outputs/apk/release/app-release.apk "$OUT"
    echo "Built $OUT (version $VERSION, versionCode $CODE, against $EXPO_PUBLIC_HOSTED_SUPABASE_URL)"
    ;;
  *)
    sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
