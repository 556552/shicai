#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLE_ROOT="$PROJECT_ROOT/apple-client"
BUILD_ROOT="${APPLE_BUILD_DIR:-$PROJECT_ROOT/build/apple-release}"
ARCHIVE_ROOT="$BUILD_ROOT/archives"
EXPORT_ROOT="$BUILD_ROOT/export"
DERIVED_DATA="$BUILD_ROOT/DerivedData"

cd "$PROJECT_ROOT"
npm run check:apple-release
npm run generate:apple-contract
mkdir -p "$ARCHIVE_ROOT" "$EXPORT_ROOT" "$DERIVED_DATA"

cd "$APPLE_ROOT"
xcodegen generate

cd "$PROJECT_ROOT"
APPLE_REQUIRE_PIXEL_BASELINES=1 node scripts/run-apple-macos-tests.mjs
APPLE_REQUIRE_PIXEL_BASELINES=1 node scripts/run-apple-simulator-tests.mjs

cd "$APPLE_ROOT"
xcodebuild archive \
  -project ShicaiApple.xcodeproj \
  -scheme ShicaiMac \
  -configuration Release \
  -destination 'generic/platform=macOS' \
  -archivePath "$ARCHIVE_ROOT/ShicaiMac.xcarchive" \
  -derivedDataPath "$DERIVED_DATA" \
  DEVELOPMENT_TEAM="$APPLE_DEVELOPMENT_TEAM" \
  CODE_SIGN_IDENTITY="$APPLE_MAC_SIGNING_IDENTITY"

MAC_APP="$ARCHIVE_ROOT/ShicaiMac.xcarchive/Products/Applications/蓍蔡.app"
NODE_RUNTIME="$MAC_APP/Contents/Resources/node-runtime"
codesign --force --timestamp --options runtime --sign "$APPLE_MAC_SIGNING_IDENTITY" "$NODE_RUNTIME"
codesign --force --timestamp --options runtime --sign "$APPLE_MAC_SIGNING_IDENTITY" "$MAC_APP"
codesign --verify --deep --strict --verbose=2 "$MAC_APP"

MAC_SUBMISSION_ZIP="$BUILD_ROOT/ShicaiMac-notarization.zip"
ditto -c -k --keepParent "$MAC_APP" "$MAC_SUBMISSION_ZIP"
xcrun notarytool submit "$MAC_SUBMISSION_ZIP" --keychain-profile "$APPLE_NOTARY_PROFILE" --wait
xcrun stapler staple "$MAC_APP"
xcrun stapler validate "$MAC_APP"
spctl --assess --type execute --verbose=2 "$MAC_APP"
MAC_ZIP="$EXPORT_ROOT/ShicaiMac.zip"
ditto -c -k --keepParent "$MAC_APP" "$MAC_ZIP"

xcodebuild archive \
  -project ShicaiApple.xcodeproj \
  -scheme ShicaiMobile \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_ROOT/ShicaiMobile.xcarchive" \
  -derivedDataPath "$DERIVED_DATA" \
  DEVELOPMENT_TEAM="$APPLE_DEVELOPMENT_TEAM"

xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_ROOT/ShicaiMobile.xcarchive" \
  -exportPath "$EXPORT_ROOT/mobile" \
  -exportOptionsPlist "$APPLE_IOS_EXPORT_OPTIONS_PLIST"

node "$PROJECT_ROOT/scripts/write-apple-release-manifest.mjs" "$EXPORT_ROOT"
echo "Apple 发布产物已生成：$EXPORT_ROOT"
