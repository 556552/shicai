#!/bin/bash
set -euo pipefail
# Builds only the isolated helper, without Node/local services or the Apple app test matrix.
project_root="$(cd "$(dirname "$0")/.." && pwd)"
helper_root="$project_root/apple-client/clipboard-helper"
output="$project_root/build/clipboard-helper"
architecture="universal"
identity=""
notary_profile=""
version="0.1.0"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch) architecture="$2"; shift 2 ;;
    --output) output="$2"; shift 2 ;;
    --sign) identity="$2"; shift 2 ;;
    --notary-profile) notary_profile="$2"; shift 2 ;;
    --version) version="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[[ "$architecture" == universal || "$architecture" == arm64 || "$architecture" == x86_64 ]] || { echo "--arch must be universal, arm64 or x86_64" >&2; exit 2; }
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "--version must be major.minor.patch" >&2; exit 2; }
[[ -z "$notary_profile" || -n "$identity" ]] || { echo "Notarization requires --sign Developer ID identity" >&2; exit 2; }
mkdir -p "$output"
application="$output/ShicaiClipboardHelper.app"
mkdir -p "$application/Contents/MacOS" "$application/Contents/Resources"
architectures=("$architecture")
if [[ "$architecture" == universal ]]; then architectures=(arm64 x86_64); fi
executables=()
for target_arch in "${architectures[@]}"; do
  scratch="$output/swift-$target_arch"
  swift build --package-path "$helper_root" --scratch-path "$scratch" --configuration release --arch "$target_arch" --product ShicaiClipboardAgent
  binary_directory="$(swift build --package-path "$helper_root" --scratch-path "$scratch" --configuration release --arch "$target_arch" --show-bin-path)"
  executables+=("$binary_directory/ShicaiClipboardAgent")
done
if [[ ${#executables[@]} == 2 ]]; then
  lipo -create "${executables[@]}" -output "$application/Contents/MacOS/ShicaiClipboardAgent"
else
  cp "${executables[0]}" "$application/Contents/MacOS/ShicaiClipboardAgent"
fi
cp "$helper_root/Configuration/Info.plist" "$application/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" "$application/Contents/Info.plist"
chmod +x "$application/Contents/MacOS/ShicaiClipboardAgent"
for target_arch in "${architectures[@]}"; do lipo -verify_arch "$target_arch" "$application/Contents/MacOS/ShicaiClipboardAgent"; done
if [[ -n "$identity" ]]; then
  codesign --force --options runtime --timestamp --entitlements "$helper_root/Configuration/ClipboardHelper.entitlements" --sign "$identity" "$application"
  codesign --verify --deep --strict --verbose=2 "$application"
else
  codesign --force --sign - "$application"
  codesign --verify --strict "$application"
fi
archive="$output/ShicaiClipboardHelper-$version-$architecture.zip"
[[ ! -e "$archive" ]] || rm "$archive"
ditto -c -k --sequesterRsrc --keepParent "$application" "$archive"
if [[ -n "$notary_profile" ]]; then
  notary_result="$output/notary-result.json"
  xcrun notarytool submit "$archive" --keychain-profile "$notary_profile" --wait --output-format json > "$notary_result"
  python3 - "$notary_result" <<'PYNOTARY'
import json, pathlib, sys
result = json.loads(pathlib.Path(sys.argv[1]).read_text())
if result.get("status") != "Accepted":
    raise SystemExit("Apple notarization did not return Accepted: " + str(result.get("status")))
PYNOTARY
  xcrun stapler staple "$application"
  xcrun stapler validate "$application"
  spctl --assess --type execute --verbose=2 "$application"
  rm "$archive"
  ditto -c -k --sequesterRsrc --keepParent "$application" "$archive"
fi
# The manifest is published only with the archive; configure its HTTPS URL in the helper.
python3 - "$archive" "$output/update-manifest.template.json" "$version" <<'PYCODE'
import hashlib, json, pathlib, sys
archive, manifest, version = sys.argv[1:]
digest = hashlib.sha256(pathlib.Path(archive).read_bytes()).hexdigest()
pathlib.Path(manifest).write_text(json.dumps({'version': version, 'downloadURL': 'https://YOUR-RELEASE-HOST/' + pathlib.Path(archive).name, 'sha256': digest, 'notes': 'Replace downloadURL with your verified HTTPS release URL.'}, indent=2))
PYCODE
printf 'Application: %s\nArchive: %s\n' "$application" "$archive"
if [[ -z "$identity" || -z "$notary_profile" ]]; then printf 'Local test artifact. Signed and notarized public distribution has not been verified.\n'; fi