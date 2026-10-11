"""Inspect a bounded helper ZIP without launching its contents or changing signed bytes."""
import argparse
import json
import pathlib
import plistlib
import stat
import struct
import subprocess
import sys
import tempfile
import unicodedata
import zipfile

ARCHIVE_LIMIT = 128 * 1024 * 1024
EXPANDED_LIMIT = 256 * 1024 * 1024
CPU_NAMES = {0x01000007: "x86_64", 0x0100000C: "arm64"}


def bounded_entry(archive, entry, limit):
    if entry.is_dir() or entry.file_size <= 0 or entry.file_size > limit:
        raise ValueError("Package entry exceeds its size limit")
    with archive.open(entry) as source:
        data = source.read(limit + 1)
    if len(data) != entry.file_size or len(data) > limit:
        raise ValueError("Package entry length does not match its declaration")
    return data


def executable_architectures(data):
    # Mach-O headers describe the actual slices; metadata alone cannot prove universal support.
    def thin_cpu(offset, size):
        endian = {b"\xcf\xfa\xed\xfe": "<", b"\xfe\xed\xfa\xcf": ">"}.get(data[offset:offset + 4])
        if size < 32 or not endian:
            raise ValueError("Expected a 64-bit Mach-O executable")
        _, cpu, _, file_type, count, command_size, _, _ = struct.unpack_from(endian + "8I", data, offset)
        if cpu not in CPU_NAMES or file_type != 2 or command_size > size - 32 or count > command_size // 8:
            raise ValueError("Invalid Mach-O executable header")
        return cpu

    magic = data[:4]
    fat_format = {b"\xca\xfe\xba\xbe": ">5I", b"\xca\xfe\xba\xbf": ">IIQQII"}.get(magic)
    if not fat_format:
        return [CPU_NAMES[thin_cpu(0, len(data))]]
    if len(data) < 8:
        raise ValueError("Truncated universal header")
    count = struct.unpack_from(">I", data, 4)[0]
    entry_size = struct.calcsize(fat_format)
    header_size = 8 + count * entry_size
    if count < 1 or count > len(CPU_NAMES) or header_size > len(data):
        raise ValueError("Invalid universal slice count")
    slices = []
    names = []
    for index in range(count):
        cpu, _, offset, size, alignment, *_ = struct.unpack_from(fat_format, data, 8 + index * entry_size)
        if offset < header_size or size < 32 or offset + size > len(data) or alignment > 30 or offset % (1 << alignment):
            raise ValueError("Invalid universal slice bounds")
        if thin_cpu(offset, size) != cpu or cpu not in CPU_NAMES or CPU_NAMES[cpu] in names:
            raise ValueError("Universal slice architecture does not match its header")
        slices.append((offset, offset + size))
        names.append(CPU_NAMES[cpu])
    slices.sort()
    if any(current[0] < previous[1] for previous, current in zip(slices, slices[1:])):
        raise ValueError("Overlapping universal slices")
    return sorted(names)


def inspected_configuration(archive_path):
    expected_path = pathlib.Path(__file__).resolve().parent.parent / "apple-client/clipboard-helper/Configuration/Info.plist"
    expected = plistlib.loads(expected_path.read_bytes())
    app_name = expected["CFBundleName"] + ".app"
    executable_name = expected["CFBundleExecutable"]
    if archive_path.stat().st_size > ARCHIVE_LIMIT:
        raise ValueError("Helper archive exceeds its size limit")
    with zipfile.ZipFile(archive_path) as archive:
        entries = archive.infolist()
        if len(entries) > 10000 or sum(entry.file_size for entry in entries) > EXPANDED_LIMIT:
            raise ValueError("Helper ZIP exceeds its expanded capacity")
        names = {}
        normalized_names = set()
        for entry in entries:
            name = entry.filename.rstrip("/")
            parts = name.split("/")
            mode = entry.external_attr >> 16
            normalized = unicodedata.normalize("NFC", name).casefold()
            if (not name or entry.orig_filename != entry.filename or len(name) > 1024 or "\\" in name or ":" in name
                    or any(part in ("", ".", "..") for part in parts) or normalized in normalized_names
                    or parts[0] not in (app_name, "__MACOSX") or entry.flag_bits & 1
                    or stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR)):
                raise ValueError("Unsafe, duplicate or unsupported helper ZIP entry")
            normalized_names.add(normalized)
            names[name] = entry
        # Validate every member, including resources and signatures: plist/Mach-O alone
        # do not prove the whole ZIP can be extracted. Stream CRC checks with actual byte limits.
        expanded = 0
        for entry in entries:
            if entry.is_dir():
                if entry.file_size:
                    raise ValueError("ZIP directory contains file data")
                continue
            size = 0
            with archive.open(entry) as source:
                while True:
                    chunk = source.read(65536)
                    if not chunk:
                        break
                    size += len(chunk)
                    expanded += len(chunk)
                    if size > entry.file_size or expanded > EXPANDED_LIMIT:
                        raise ValueError("ZIP exceeds its actual expanded capacity")
            if size != entry.file_size:
                raise ValueError("ZIP member length does not match its declaration")
        info_entry = names.get(app_name + "/Contents/Info.plist")
        if info_entry is None:
            raise ValueError("Missing helper Info.plist")
        configuration = plistlib.loads(bounded_entry(archive, info_entry, 65536))
        fields = {"serverURL": "ShicaiClipboardServerURL", "version": "CFBundleShortVersionString", "minimumMacOS": "LSMinimumSystemVersion"}
        if not isinstance(configuration, dict) or any(not isinstance(configuration.get(key), str) or not configuration[key].strip() for key in fields.values()):
            raise ValueError("Helper public configuration is incomplete")
        for key in ("CFBundleName", "CFBundleIdentifier", "CFBundleExecutable", "CFBundlePackageType"):
            if configuration.get(key) != expected[key]:
                raise ValueError("Helper application identity does not match this product")
        binary_entry = names.get(app_name + "/Contents/MacOS/" + executable_name)
        if binary_entry is None:
            raise ValueError("Missing helper executable")
        architectures = executable_architectures(bounded_entry(archive, binary_entry, ARCHIVE_LIMIT))
        result = {field: configuration[key] for field, key in fields.items()}
        result["architectures"] = architectures
        return result, app_name


def verify_notarized(archive_path, app_name):
    if sys.platform != "darwin":
        raise ValueError("Public notarized packages must be verified on macOS")
    # All ZIP names/types/capacities have already been checked; ditto preserves Apple ticket metadata.
    # The extracted application is inspected by Apple tools and is never executed.
    with tempfile.TemporaryDirectory(prefix=".signature-check-", dir=archive_path.parent) as directory:
        application = str(pathlib.Path(directory) / app_name)
        commands = [
            ["/usr/bin/ditto", "-x", "-k", str(archive_path), directory],
            ["/usr/bin/codesign", "--verify", "--deep", "--strict", application],
            ["/usr/bin/codesign", "--display", "--verbose=4", application],
            ["/usr/bin/xcrun", "stapler", "validate", application],
            ["/usr/sbin/spctl", "--assess", "--type", "execute", "--verbose=2", application],
        ]
        for command in commands:
            result = subprocess.run(command, check=True, capture_output=True, text=True, timeout=45)
            if command[1] == "--display" and "Authority=Developer ID Application:" not in result.stderr:
                raise ValueError("Public package is not Developer ID signed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=pathlib.Path)
    parser.add_argument("--notarized", action="store_true")
    options = parser.parse_args()
    try:
        configuration, app_name = inspected_configuration(options.archive)
        if options.notarized:
            verify_notarized(options.archive, app_name)
        print(json.dumps(configuration))
    except (OSError, ValueError, KeyError, EOFError, NotImplementedError, zipfile.BadZipFile, RuntimeError, struct.error, subprocess.SubprocessError) as error:
        # Tool output may contain local paths/certificate details; publish only a stable diagnostic.
        raise SystemExit("Helper package configuration, executable or signature verification failed") from error


if __name__ == "__main__":
    main()