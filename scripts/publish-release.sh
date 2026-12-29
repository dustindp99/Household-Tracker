#!/usr/bin/env bash
# Publishes the APK from `npm run android:release` as a GitHub release, tagged v<version>.
# The site's Download button (household.dustshop.dev/download/latest) points at the file
# household-tracker.apk on the latest release, so the asset always gets that name.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p 'require("./app.json").expo.version')"
CODE="$(node -p 'require("./app.json").expo.android.versionCode')"
APK="dist/household-tracker-$VERSION-$CODE.apk"
TAG="v$VERSION"

[[ -f "$APK" ]] || { echo "No $APK. Run: npm run android:release" >&2; exit 1; }
if gh release view "$TAG" >/dev/null 2>&1; then
  echo "Release $TAG already exists. Raise expo.version and expo.android.versionCode in app.json, then rebuild." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain --untracked-files=no)" ]] || [[ "$(git rev-parse HEAD)" != "$(git rev-parse '@{u}' 2>/dev/null)" ]]; then
  echo "Commit and push first, so the release tag points at the code that was built." >&2
  exit 1
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp "$APK" "$STAGE/household-tracker.apk"
gh release create "$TAG" "$STAGE/household-tracker.apk" \
  --title "Household Tracker $VERSION" \
  --notes "Android app, version $VERSION (versionCode $CODE). Install it from https://household.dustshop.dev/download"
echo "Published $TAG. The download link now serves it."
