#!/bin/bash
set -euo pipefail
# Package only the keyboard companion; the Web/native clients are not built here.
project_root="$(cd "$(dirname "$0")/.." && pwd)"
helper_root="$project_root/apple-client/keyboard-helper"
output="$project_root/build/keyboard-helper"
architecture="$(uname -m)"
identity=""
notary_profile=""
version="1.0.0"
server_url=""
distribution="development"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch|--output|--sign|--notary-profile|--version|--server-url)
      [[ $# -ge 2 && -n "$2" && "$2" != --* ]] || { echo "$1 requires a value" >&2; exit 2; }
      case "$1" in
        --arch) architecture="$2" ;;
        --output) output="$2" ;;
        --sign) identity="$2" ;;
        --notary-profile) notary_profile="$2" ;;
        --version) version="$2" ;;
        --server-url) server_url="$2" ;;
      esac
      shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[[ "$architecture" == universal || "$architecture" == arm64 || "$architecture" == x86_64 ]] || { echo "--arch must be universal, arm64 or x86_64" >&2; exit 2; }
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo "--version must be major.minor.patch" >&2; exit 2; }
[[ -z "$notary_profile" || ( -n "$identity" && "$identity" != - ) ]] || { echo "Notarization requires a Developer ID --sign identity" >&2; exit 2; }
staging="$(mktemp -d /tmp/shicai-keyboard-package.XXXXXX)"
trap 'rm -rf "$staging"' EXIT
mkdir -p "$output"
output="$(cd "$output" && pwd)"
if [[ -n "$server_url" ]]; then
  server_url="$(swift run --package-path "$helper_root" --scratch-path "$staging/swift-$(uname -m)" --configuration release ShicaiKeyboardConfig "$server_url")"
fi
application="$staging/ShicaiKeyboardHelper.app"
mkdir -p "$application/Contents/MacOS" "$application/Contents/Resources"
architectures=("$architecture")
if [[ "$architecture" == universal ]]; then architectures=(arm64 x86_64); fi
executables=()
for target_arch in "${architectures[@]}"; do
  scratch="$staging/swift-$target_arch"
  swift build --package-path "$helper_root" --scratch-path "$scratch" --configuration release --arch "$target_arch" --product ShicaiKeyboardAgent
  binary_directory="$(swift build --package-path "$helper_root" --scratch-path "$scratch" --configuration release --arch "$target_arch" --show-bin-path)"
  executables+=("$binary_directory/ShicaiKeyboardAgent")
done
if [[ ${#executables[@]} == 2 ]]; then
  lipo -create "${executables[@]}" -output "$application/Contents/MacOS/ShicaiKeyboardAgent"
else
  cp "${executables[0]}" "$application/Contents/MacOS/ShicaiKeyboardAgent"
fi
cp "$helper_root/Configuration/Info.plist" "$application/Contents/Info.plist"
python3 - "$application/Contents/Info.plist" "$version" "$server_url" <<'PYPLIST'
import pathlib, plistlib, sys
path, version, server_url = sys.argv[1:]
value = plistlib.loads(pathlib.Path(path).read_bytes())
value['CFBundleShortVersionString'] = version
if server_url:
    value['ShicaiKeyboardServerURL'] = server_url
pathlib.Path(path).write_bytes(plistlib.dumps(value, sort_keys=False))
PYPLIST
chmod +x "$application/Contents/MacOS/ShicaiKeyboardAgent"
for target_arch in "${architectures[@]}"; do lipo -verify_arch "$target_arch" "$application/Contents/MacOS/ShicaiKeyboardAgent"; done
if [[ -n "$identity" && "$identity" != - ]]; then
  codesign --force --options runtime --timestamp --entitlements "$helper_root/Configuration/KeyboardHelper.entitlements" --sign "$identity" "$application"
else
  codesign --force --sign - "$application"
fi
codesign --verify --deep --strict "$application"
archive="$staging/ShicaiKeyboardHelper-$version-$architecture.zip"
ditto -c -k --sequesterRsrc --keepParent "$application" "$archive"
if [[ -n "$notary_profile" ]]; then
  xcrun notarytool submit "$archive" --keychain-profile "$notary_profile" --wait --output-format json > "$staging/notary-result.json"
  python3 - "$staging/notary-result.json" <<'PYNOTARY'
import json, pathlib, sys
value = json.loads(pathlib.Path(sys.argv[1]).read_text())
if value.get('status') != 'Accepted':
    raise SystemExit('Apple notarization did not return Accepted: ' + str(value.get('status')))
PYNOTARY
  xcrun stapler staple "$application"
  xcrun stapler validate "$application"
  spctl --assess --type execute "$application"
  distribution="notarized"
  rm "$archive"
  ditto -c -k --sequesterRsrc --keepParent "$application" "$archive"
fi
python3 - "$archive" "$staging/release-metadata.json" "$version" "$server_url" "$distribution" "${architectures[@]}" <<'PYMETADATA'
import hashlib, json, pathlib, sys
archive, metadata, version, server_url, distribution, *architectures = sys.argv[1:]
archive = pathlib.Path(archive)
value = dict(protocolVersion=1, version=version, fileName=archive.name, byteLength=archive.stat().st_size,
             sha256=hashlib.sha256(archive.read_bytes()).hexdigest(), serverURL=server_url,
             minimumMacOS='13.0', architectures=architectures, distribution=distribution)
pathlib.Path(metadata).write_text(json.dumps(value, ensure_ascii=False, indent=2))
PYMETADATA
ditto "$application" "$output/ShicaiKeyboardHelper.app"
cp "$archive" "$output/$(basename "$archive")"
# Publish metadata last so a server cannot advertise an incomplete archive.
cp "$staging/release-metadata.json" "$output/.release-metadata.json.tmp"
mv "$output/.release-metadata.json.tmp" "$output/release-metadata.json"
printf 'Application: %s\nArchive: %s\nDistribution: %s\n' "$output/ShicaiKeyboardHelper.app" "$output/$(basename "$archive")" "$distribution"