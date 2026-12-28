#!/usr/bin/env bash
# Builds the Android development build on this computer and installs it over USB.
#
#   scripts/android.sh build     regenerate android/ from app.json, then compile the app
#   scripts/android.sh install   install the last build on the USB phone, then run `usb`
#   scripts/android.sh usb       let the USB phone reach Expo (8081) and local Supabase (54321)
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
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
