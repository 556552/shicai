#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLE_ROOT="$PROJECT_ROOT/apple-client"
BUILD_ROOT="${APPLE_BUILD_DIR:-$PROJECT_ROOT/build/apple-release}"
ARCHIVE_ROOT="$BUILD_ROOT/archives"
EXPORT_ROOT="$BUILD_ROOT/export"
DERIVED_DATA="$BUILD_ROOT/DerivedData"
UNIVERSAL_NODE_RUNTIME="$BUILD_ROOT/node-runtime-universal"
NOTARY_RESULT="$BUILD_ROOT/notarization.json"
APPLE_BUILD_NUMBER="${APPLE_BUILD_NUMBER:-1}"

[[ "$APPLE_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || { echo "APPLE_BUILD_NUMBER 必须为正整数" >&2; exit 1; }

cd "$PROJECT_ROOT"
npm run check:apple-release
npm run check:apple-real-device-evidence
npm run generate:apple-contract
mkdir -p "$ARCHIVE_ROOT" "$EXPORT_ROOT" "$DERIVED_DATA"
TEST_EVIDENCE_ROOT="$(mktemp -d "$BUILD_ROOT/apple-test-results.XXXXXX")"
node scripts/prepare-apple-node-runtime.mjs "$UNIVERSAL_NODE_RUNTIME"
export APPLE_NODE_RUNTIME_UNIVERSAL="$UNIVERSAL_NODE_RUNTIME"
# 正式发布固定跑完整视觉矩阵，不能通过环境变量缩减为单一变体绕过预检。
RELEASE_UI_VARIANTS="standard,dark,high-contrast,reduced-transparency,reduced-motion,large-text"

cd "$APPLE_ROOT"
xcodegen generate

cd "$PROJECT_ROOT"
APPLE_TEST_RESULT_DIR="$TEST_EVIDENCE_ROOT" APPLE_UI_TEST_VARIANTS="$RELEASE_UI_VARIANTS" APPLE_REQUIRE_PIXEL_BASELINES=1 node scripts/run-apple-macos-tests.mjs
APPLE_TEST_RESULT_DIR="$TEST_EVIDENCE_ROOT" APPLE_UI_TEST_VARIANTS="$RELEASE_UI_VARIANTS" APPLE_REQUIRE_PIXEL_BASELINES=1 node scripts/run-apple-simulator-tests.mjs
APPLE_TEST_RESULT_DIR="$TEST_EVIDENCE_ROOT" APPLE_UI_TEST_VARIANTS=standard node scripts/run-apple-watch-tests.mjs

cd "$APPLE_ROOT"
xcodebuild archive \
  -project ShicaiApple.xcodeproj \
  -scheme ShicaiMac \
  -configuration Release \
  -destination 'generic/platform=macOS' \
  -archivePath "$ARCHIVE_ROOT/ShicaiMac.xcarchive" \
  -derivedDataPath "$DERIVED_DATA" \
  ARCHS="arm64 x86_64" \
  ONLY_ACTIVE_ARCH=NO \
  CURRENT_PROJECT_VERSION="$APPLE_BUILD_NUMBER" \
  DEVELOPMENT_TEAM="$APPLE_DEVELOPMENT_TEAM" \
  CODE_SIGN_IDENTITY="$APPLE_MAC_SIGNING_IDENTITY"

MAC_APP="$ARCHIVE_ROOT/ShicaiMac.xcarchive/Products/Applications/蓍蔡.app"
APPLE_BUILD_NUMBER="$APPLE_BUILD_NUMBER" node "$PROJECT_ROOT/scripts/verify-apple-archive.mjs" macos "$ARCHIVE_ROOT/ShicaiMac.xcarchive"
NODE_RUNTIME="$MAC_APP/Contents/Resources/node-runtime"
ONNX_NATIVE_ROOT="$MAC_APP/Contents/Resources/node_modules/onnxruntime-node"
lipo "$NODE_RUNTIME" -verify_arch arm64 x86_64
test -d "$ONNX_NATIVE_ROOT" || { echo "macOS App 缺少 ONNX 原生运行时" >&2; exit 1; }
# Library Validation 要求嵌套原生代码与宿主同团队签名，必须先签叶子代码再封装外层 App。
ONNX_NATIVE_COUNT=0
while IFS= read -r -d '' native_code; do
  codesign --force --timestamp --options runtime --sign "$APPLE_MAC_SIGNING_IDENTITY" "$native_code"
  codesign --verify --strict --verbose=2 "$native_code"
  ONNX_NATIVE_COUNT=$((ONNX_NATIVE_COUNT + 1))
done < <(find "$ONNX_NATIVE_ROOT" -type f \( -name '*.node' -o -name '*.dylib' \) -print0)
test "$ONNX_NATIVE_COUNT" -gt 0 || { echo "macOS App 的 ONNX 运行时缺少可签名原生代码" >&2; exit 1; }
codesign --force --timestamp --options runtime --entitlements Configuration/ShicaiNode.entitlements --sign "$APPLE_MAC_SIGNING_IDENTITY" "$NODE_RUNTIME"
codesign --force --timestamp --options runtime --entitlements Configuration/ShicaiMac.entitlements --sign "$APPLE_MAC_SIGNING_IDENTITY" "$MAC_APP"
codesign --verify --deep --strict --verbose=2 "$MAC_APP"

MAC_SUBMISSION_ZIP="$BUILD_ROOT/ShicaiMac-notarization.zip"
ditto -c -k --keepParent "$MAC_APP" "$MAC_SUBMISSION_ZIP"
xcrun notarytool submit "$MAC_SUBMISSION_ZIP" --keychain-profile "$APPLE_NOTARY_PROFILE" --wait --output-format json > "$NOTARY_RESULT"
node -e 'const fs=require("node:fs");const value=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));if(value.status!=="Accepted")throw new Error(`Apple 公证未接受：${value.status??"unknown"}`)' "$NOTARY_RESULT"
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
  CURRENT_PROJECT_VERSION="$APPLE_BUILD_NUMBER" \
  DEVELOPMENT_TEAM="$APPLE_DEVELOPMENT_TEAM"

MOBILE_APP="$ARCHIVE_ROOT/ShicaiMobile.xcarchive/Products/Applications/蓍蔡.app"
APPLE_BUILD_NUMBER="$APPLE_BUILD_NUMBER" node "$PROJECT_ROOT/scripts/verify-apple-archive.mjs" ios "$ARCHIVE_ROOT/ShicaiMobile.xcarchive"
codesign --verify --deep --strict --verbose=2 "$MOBILE_APP"

xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_ROOT/ShicaiMobile.xcarchive" \
  -exportPath "$EXPORT_ROOT/mobile" \
  -exportOptionsPlist "$APPLE_IOS_EXPORT_OPTIONS_PLIST"

IPA_PATH="$(find "$EXPORT_ROOT/mobile" -maxdepth 1 -type f -name '*.ipa' -print -quit)"
test -n "$IPA_PATH" || { echo "iOS 导出缺少 IPA" >&2; exit 1; }
IPA_VERIFY_ROOT="$(mktemp -d "$BUILD_ROOT/ipa-verification.XXXXXX")"
ditto -x -k "$IPA_PATH" "$IPA_VERIFY_ROOT"
EXPORTED_MOBILE_APP="$(find "$IPA_VERIFY_ROOT/Payload" -maxdepth 1 -type d -name '*.app' -print -quit)"
test -n "$EXPORTED_MOBILE_APP" || { echo "IPA 缺少 Payload App" >&2; exit 1; }
codesign --verify --deep --strict --verbose=2 "$EXPORTED_MOBILE_APP"
test -f "$EXPORTED_MOBILE_APP/Assets.car"
plutil -lint "$EXPORTED_MOBILE_APP/PrivacyInfo.xcprivacy"
test "$(plutil -extract CFBundleVersion raw -o - "$EXPORTED_MOBILE_APP/Info.plist")" = "$APPLE_BUILD_NUMBER"

TEST_EVIDENCE_ARCHIVE="$EXPORT_ROOT/AppleNativeTestEvidence.tar.gz"
PIXEL_BASELINE_ROOT="$APPLE_ROOT/UITests/Baselines"
PIXEL_APPROVAL_SOURCE="$PIXEL_BASELINE_ROOT/approval-manifest.json"
PIXEL_APPROVAL_EXPORT="$EXPORT_ROOT/apple-pixel-approval-manifest.json"
test -d "$TEST_EVIDENCE_ROOT"
test -f "$PIXEL_APPROVAL_SOURCE"
tar -czf "$TEST_EVIDENCE_ARCHIVE" \
  -C "$(dirname "$TEST_EVIDENCE_ROOT")" "$(basename "$TEST_EVIDENCE_ROOT")" \
  -C "$(dirname "$PIXEL_BASELINE_ROOT")" "$(basename "$PIXEL_BASELINE_ROOT")"
cp "$PIXEL_APPROVAL_SOURCE" "$PIXEL_APPROVAL_EXPORT"

APPLE_BUILD_NUMBER="$APPLE_BUILD_NUMBER" \
APPLE_NOTARY_RESULT_PATH="$NOTARY_RESULT" \
APPLE_TEST_EVIDENCE_ROOT="$TEST_EVIDENCE_ROOT" \
APPLE_TEST_EVIDENCE_ARCHIVE="$TEST_EVIDENCE_ARCHIVE" \
APPLE_PIXEL_BASELINE_ROOT="$PIXEL_BASELINE_ROOT" \
APPLE_PIXEL_APPROVAL_MANIFEST="$PIXEL_APPROVAL_EXPORT" \
node "$PROJECT_ROOT/scripts/write-apple-release-manifest.mjs" "$EXPORT_ROOT"
echo "Apple 发布产物已生成：$EXPORT_ROOT"
