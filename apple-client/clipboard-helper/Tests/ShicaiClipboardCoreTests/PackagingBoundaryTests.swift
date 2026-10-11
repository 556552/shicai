import Foundation
import XCTest
@testable import ShicaiClipboardCore

final class PackagingBoundaryTests: XCTestCase {
    // All external build/signing tools are fixtures. The menu app and clipboard never run.
    private final class Fixture {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("helper-package-" + UUID().uuidString, isDirectory: true)
        let script: URL
        var output: URL { root.appendingPathComponent("output") }
        var oldApp: URL { output.appendingPathComponent("ShicaiClipboardHelper.app/old-marker") }
        var archive: URL { output.appendingPathComponent("ShicaiClipboardHelper-0.1.0-arm64.zip") }
        var metadata: URL { output.appendingPathComponent("release-metadata.json") }
        init() throws {
            var repository = URL(fileURLWithPath: #filePath)
            for _ in 0..<5 { repository.deleteLastPathComponent() }
            script = repository.appendingPathComponent("scripts/build-clipboard-helper.sh")
            let bin = root.appendingPathComponent("bin")
            try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
            try FileManager.default.createDirectory(at: oldApp.deletingLastPathComponent(), withIntermediateDirectories: true)
            for file in [oldApp, archive, metadata, output.appendingPathComponent("notary-result.json")] { try Data("previous release".utf8).write(to: file) }
            let driver = #"""
#!/usr/bin/env python3
import json, os, pathlib, sys, zipfile
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
failure = os.environ.get('MOCK_FAILURE', '')
if name == 'swift':
    if args[0] == 'run':
        if failure == 'url': sys.exit(1)
        print(args[-1]); sys.exit(0)
    target = pathlib.Path(args[args.index('--scratch-path') + 1]) / 'fixture-bin'
    target.mkdir(parents=True, exist_ok=True)
    (target / 'ShicaiClipboardAgent').write_text('fixture executable, never launched')
    if '--show-bin-path' in args: print(target)
elif name == 'lipo':
    if args[0] == '-archs': print('x86_64' if failure == 'architecture' else os.environ.get('MOCK_ARCH', 'arm64'))
    elif args[0] == '-create': pathlib.Path(args[-1]).write_text('fixture universal executable, never launched')
elif name == 'codesign':
    if failure == 'sign': sys.exit(1)
elif name == 'ditto':
    source, target = map(pathlib.Path, args[-2:])
    with zipfile.ZipFile(target, 'w') as archive:
        for item in source.rglob('*'):
            if item.is_file(): archive.write(item, item.relative_to(source.parent))
elif name == 'xcrun':
    if args[0] == 'notarytool': print(json.dumps({'status': 'Invalid' if failure == 'notary' else 'Accepted'}))
    elif failure == 'staple': sys.exit(1)
elif name == 'spctl' and failure == 'assessment': sys.exit(1)
"""#
            for tool in ["swift", "lipo", "codesign", "ditto", "xcrun", "spctl"] {
                let file = bin.appendingPathComponent(tool)
                try Data(driver.utf8).write(to: file)
                try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: file.path)
            }
        }
        deinit { try? FileManager.default.removeItem(at: root) }
        func run(_ arguments: [String] = [], failure: String = "", architecture: String = "arm64") throws -> Int32 {
            let process = Process(); process.executableURL = URL(fileURLWithPath: "/bin/bash")
            process.arguments = [script.path, "--arch", architecture, "--output", output.path] + arguments
            var environment = ProcessInfo.processInfo.environment
            environment["PATH"] = root.appendingPathComponent("bin").path + ":" + (environment["PATH"] ?? "/usr/bin:/bin")
            environment["MOCK_FAILURE"] = failure; environment["MOCK_ARCH"] = architecture == "universal" ? "arm64 x86_64" : architecture
            process.environment = environment
            let pipe = Pipe(); process.standardOutput = pipe; process.standardError = pipe
            try process.run(); let text = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            process.waitUntilExit()
            if process.terminationStatus != 0 && failure.isEmpty && arguments.isEmpty { XCTFail(text) }
            return process.terminationStatus
        }
        func interruptPublication(_ mode: String) throws -> Int32 {
            let staging = output.appendingPathComponent(".release.signal-fixture")
            let app = staging.appendingPathComponent("ShicaiClipboardHelper.app")
            try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
            try Data("new release".utf8).write(to: app.appendingPathComponent("new-marker"))
            for name in [archive.lastPathComponent, "notary-result.json", "update-manifest.template.json", "release-metadata.json"] {
                try Data("new release".utf8).write(to: staging.appendingPathComponent(name))
            }
            let driver = #"""
import json, os, pathlib, runpy, signal, sys
publisher, staging, output, archive, mode = sys.argv[1:]
staging, output = map(pathlib.Path, [staging, output])
original = os.replace
interrupted = False
def fault(source, destination):
    global interrupted
    source, destination = map(pathlib.Path, [source, destination])
    if mode == 'prepare-kill' and destination.name == 'transaction.json' and not destination.exists():
        os.kill(os.getpid(), signal.SIGKILL)
    original(source, destination)
    new_app = source.parent == staging and destination == output / 'ShicaiClipboardHelper.app'
    backup_app = destination.parent.name.startswith('.previous.') and destination.name == 'ShicaiClipboardHelper.app'
    committed = destination.name == 'transaction.json' and json.loads(destination.read_text())['phase'] == 'committed'
    restored_app = source.parent.name.startswith('.previous.') and destination == output / 'ShicaiClipboardHelper.app'
    if mode == 'rollback-kill' and interrupted and restored_app:
        os.kill(os.getpid(), signal.SIGKILL)
    if not interrupted and (new_app and mode in ['term', 'kill', 'rollback-kill'] or backup_app and mode == 'int-backup' or committed and mode == 'commit-kill'):
        interrupted = True
        signum = signal.SIGINT if mode == 'int-backup' else signal.SIGTERM if mode in ['term', 'rollback-kill'] else signal.SIGKILL
        os.kill(os.getpid(), signum)
os.replace = fault
sys.argv = [publisher, 'publish', str(staging), str(output), archive]
runpy.run_path(publisher, run_name='__main__')
"""#
            let process = Process(); process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
            process.arguments = ["python3", "-c", driver, script.deletingLastPathComponent().appendingPathComponent("publish-clipboard-helper.py").path, staging.path, output.path, archive.lastPathComponent, mode]
            let pipe = Pipe(); process.standardOutput = pipe; process.standardError = pipe
            try process.run(); _ = pipe.fileHandleForReading.readDataToEndOfFile(); process.waitUntilExit()
            // The build script removes its temporary staging directory on publisher termination.
            if mode == "prepare-kill" { try FileManager.default.removeItem(at: staging) }
            return process.terminationStatus
        }
        func assertPreviousRelease(file: StaticString = #filePath, line: UInt = #line) throws {
            for path in [oldApp, archive, metadata] { XCTAssertEqual(try String(contentsOf: path, encoding: .utf8), "previous release", file: file, line: line) }
            XCTAssertFalse(FileManager.default.fileExists(atPath: output.appendingPathComponent(".build.lock").path), file: file, line: line)
            XCTAssertFalse(try FileManager.default.contentsOfDirectory(atPath: output.path).contains(where: { $0.hasPrefix(".release.") || $0.hasPrefix(".previous.") }), file: file, line: line)
        }
    }
    func testFailedBuildsKeepThePreviousCompleteRelease() throws {
        for failure in ["url", "sign", "notary", "staple", "assessment", "architecture"] {
            let fixture = try Fixture()
            XCTAssertNotEqual(try fixture.run(["--server-url", "https://example.invalid/studio", "--sign", "Fixture identity", "--notary-profile", "Fixture profile"], failure: failure), 0, failure)
            try fixture.assertPreviousRelease()
        }
    }
    func testRepeatedBuildProducesFreshBundleAndMatchingMetadata() throws {
        let fixture = try Fixture()
        XCTAssertEqual(try fixture.run(["--server-url", "https://example.invalid/studio"]), 0)
        XCTAssertFalse(FileManager.default.fileExists(atPath: fixture.oldApp.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: fixture.output.appendingPathComponent("notary-result.json").path))
        let metadata = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture.metadata)) as? [String: Any])
        let bytes = try Data(contentsOf: fixture.archive)
        XCTAssertEqual(metadata["sha256"] as? String, helperHash(bytes)); XCTAssertEqual(metadata["byteLength"] as? Int, bytes.count)
        XCTAssertEqual(metadata["serverURL"] as? String, "https://example.invalid/studio")
        XCTAssertEqual(metadata["architectures"] as? [String], ["arm64"])
        XCTAssertEqual(metadata["distribution"] as? String, "development")
        let plist = try XCTUnwrap(PropertyListSerialization.propertyList(from: Data(contentsOf: fixture.output.appendingPathComponent("ShicaiClipboardHelper.app/Contents/Info.plist")), format: nil) as? [String: Any])
        XCTAssertEqual(metadata["minimumMacOS"] as? String, plist["LSMinimumSystemVersion"] as? String)
        XCTAssertEqual(metadata["version"] as? String, plist["CFBundleShortVersionString"] as? String)
        XCTAssertEqual(try fixture.run(), 0)
        let generic = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture.metadata)) as? [String: Any])
        XCTAssertTrue(generic["serverURL"] is NSNull)
    }
    func testMissingAndInvalidParametersDoNotTouchPreviousArtifacts() throws {
        for arguments in [["--arch"], ["--output"], ["--version"], ["--sign"], ["--notary-profile"], ["--server-url"], ["--version", "01.2.3"], ["--arch", "other"], ["--notary-profile", "profile"], ["--unknown"]] {
            let fixture = try Fixture()
            XCTAssertEqual(try fixture.run(arguments), 2, arguments.joined(separator: " "))
            try fixture.assertPreviousRelease()
        }
    }
    func testConcurrentOutputLockPreservesTheOtherBuild() throws {
        let fixture = try Fixture(), lock = fixture.output.appendingPathComponent(".build.lock")
        try FileManager.default.createDirectory(at: lock, withIntermediateDirectories: true)
        XCTAssertNotEqual(try fixture.run(["--server-url", "https://example.invalid"]), 0)
        XCTAssertTrue(FileManager.default.fileExists(atPath: lock.path))
        XCTAssertEqual(try String(contentsOf: fixture.metadata, encoding: .utf8), "previous release")
        XCTAssertEqual(try String(contentsOf: fixture.oldApp, encoding: .utf8), "previous release")
    }
    func testSignalsRestoreOldReleaseOrPreserveCommittedNewRelease() throws {
        for mode in ["prepare-kill", "term", "int-backup", "kill", "rollback-kill", "commit-kill"] {
            let fixture = try Fixture()
            XCTAssertNotEqual(try fixture.interruptPublication(mode), 0, mode)
            if ["term", "int-backup"].contains(mode) { try fixture.assertPreviousRelease() }
            // Recovery happens before another build, even when that new build subsequently fails.
            XCTAssertNotEqual(try fixture.run(["--server-url", "https://example.invalid"], failure: "sign"), 0)
            if mode == "commit-kill" {
                XCTAssertEqual(try String(contentsOf: fixture.metadata, encoding: .utf8), "new release")
                XCTAssertEqual(try String(contentsOf: fixture.output.appendingPathComponent("ShicaiClipboardHelper.app/new-marker"), encoding: .utf8), "new release")
                XCTAssertFalse(try FileManager.default.contentsOfDirectory(atPath: fixture.output.path).contains(where: { $0.hasPrefix(".previous.") || $0.hasPrefix(".release.") }))
            } else { try fixture.assertPreviousRelease() }
        }
    }
    func testUnknownTransactionIsPreservedAndBlocksReplacement() throws {
        let fixture = try Fixture(), unknown = fixture.output.appendingPathComponent(".previous.unknown/opaque-backup")
        try FileManager.default.createDirectory(at: unknown.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("keep unknown data".utf8).write(to: unknown)
        XCTAssertNotEqual(try fixture.run(["--server-url", "https://example.invalid"]), 0)
        XCTAssertEqual(try String(contentsOf: unknown, encoding: .utf8), "keep unknown data")
        XCTAssertEqual(try String(contentsOf: fixture.metadata, encoding: .utf8), "previous release")
        XCTAssertEqual(try String(contentsOf: fixture.oldApp, encoding: .utf8), "previous release")
    }
    func testNotarizedMetadataRequiresEveryVerificationStep() throws {
        let fixture = try Fixture()
        XCTAssertEqual(try fixture.run(["--sign", "Fixture identity", "--notary-profile", "Fixture profile"], architecture: "universal"), 0)
        let metadata = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture.metadata)) as? [String: Any])
        XCTAssertEqual(metadata["distribution"] as? String, "notarized")
        XCTAssertEqual(metadata["architectures"] as? [String], ["arm64", "x86_64"])
    }
}