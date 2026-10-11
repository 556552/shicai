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
[[ ${#version} -le 80 && "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo "--version must be major.minor.patch without leading zeroes" >&2; exit 2; }
[[ -z "$notary_profile" || -n "$identity" ]] || { echo "Notarization requires --sign Developer ID identity" >&2; exit 2; }
mkdir -p "$output"
output="$(cd "$output" && pwd)"
lock_directory="$output/.build.lock"
if ! mkdir "$lock_directory" 2>/dev/null; then echo "Helper output is locked by another build; if it exited unexpectedly, remove $lock_directory before retrying" >&2; exit 1; fi
release_staging=""
cleanup_release() {
  if [[ -n "$release_staging" ]]; then rm -rf "$release_staging"; fi
  rmdir "$lock_directory" 2>/dev/null || true
}
trap cleanup_release EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Recover an interrupted artifact transaction before creating or replacing another release.
python3 "$project_root/scripts/publish-clipboard-helper.py" recover "$output"
release_staging="$(mktemp -d "$output/.release.XXXXXX")"
if [[ -n "$server_url" ]]; then
  # This small CLI reuses Core URL rules and does not start the agent or read a pasteboard.
  server_url="$(swift run --package-path "$helper_root" --scratch-path "$output/swift-$(uname -m)" --configuration release ShicaiClipboardConfig --server-url "$server_url")"
fi
application="$release_staging/ShicaiClipboardHelper.app"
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
# Bundle defaults contain only the public service URL; write them before signing.
python3 - "$application/Contents/Info.plist" "$version" "$server_url" <<'PYPLIST'
import pathlib, plistlib, sys
path, version, server_url = sys.argv[1:]
configuration = plistlib.loads(pathlib.Path(path).read_bytes())
configuration['CFBundleShortVersionString'] = version
if server_url:
    configuration['ShicaiClipboardServerURL'] = server_url
else:
    configuration.pop('ShicaiClipboardServerURL', None)
pathlib.Path(path).write_bytes(plistlib.dumps(configuration, sort_keys=False))
PYPLIST
chmod +x "$application/Contents/MacOS/ShicaiClipboardAgent"
for target_arch in "${architectures[@]}"; do lipo -verify_arch "$target_arch" "$application/Contents/MacOS/ShicaiClipboardAgent"; done
if [[ -n "$identity" ]]; then
  codesign --force --options runtime --timestamp --entitlements "$helper_root/Configuration/ClipboardHelper.entitlements" --sign "$identity" "$application"
  codesign --verify --deep --strict --verbose=2 "$application"
else
  codesign --force --sign - "$application"
  codesign --verify --strict "$application"
fi
archive="$release_staging/ShicaiClipboardHelper-$version-$architecture.zip"
ditto -c -k --sequesterRsrc --keepParent "$application" "$archive"
if [[ -n "$notary_profile" ]]; then
  notary_result="$release_staging/notary-result.json"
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
  distribution="notarized"
fi
# The manifest is published only with the archive; configure its HTTPS URL in the helper.
actual_architectures="$(lipo -archs "$application/Contents/MacOS/ShicaiClipboardAgent")"
python3 - "$archive" "$release_staging/update-manifest.template.json" "$release_staging/release-metadata.json" "$application/Contents/Info.plist" "$version" "$server_url" "$architecture" "$actual_architectures" "$distribution" <<'PYCODE'
import hashlib, json, pathlib, plistlib, sys
archive, manifest, metadata, info, version, server_url, architecture, actual_architectures, distribution = sys.argv[1:]
archive_path = pathlib.Path(archive)
configuration = plistlib.loads(pathlib.Path(info).read_bytes())
architectures = ['arm64', 'x86_64'] if architecture == 'universal' else [architecture]
minimum_system = configuration.get('LSMinimumSystemVersion')
if configuration.get('CFBundleShortVersionString') != version or configuration.get('ShicaiClipboardServerURL') != (server_url or None) or not isinstance(minimum_system, str) or not minimum_system:
    raise SystemExit('Helper bundle configuration does not match the requested release')
if set(actual_architectures.split()) != set(architectures):
    raise SystemExit('Helper executable architectures do not match the requested release')
digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
pathlib.Path(manifest).write_text(json.dumps({'version': version, 'downloadURL': 'https://YOUR-RELEASE-HOST/' + archive_path.name, 'sha256': digest, 'notes': 'Replace downloadURL with your verified HTTPS release URL.'}, indent=2))
pathlib.Path(metadata).write_text(json.dumps({'protocolVersion': 1, 'version': version, 'fileName': archive_path.name, 'byteLength': archive_path.stat().st_size, 'sha256': digest, 'serverURL': server_url or None, 'minimumMacOS': minimum_system, 'architectures': architectures, 'distribution': distribution}, indent=2))
PYCODE
# Metadata is committed last; a journal preserves rollback/retry across process termination.
python3 "$project_root/scripts/publish-clipboard-helper.py" publish "$release_staging" "$output" "$(basename "$archive")"
application="$output/ShicaiClipboardHelper.app"
archive="$output/$(basename "$archive")"
printf 'Application: %s\nArchive: %s\n' "$application" "$archive"
if [[ -z "$identity" || -z "$notary_profile" ]]; then printf 'Local test artifact. Signed and notarized public distribution has not been verified.\n'; fi