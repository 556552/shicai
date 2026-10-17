import AppKit
import CryptoKit
import Foundation
import XCTest
@testable import ShicaiClipboardCore

final class ClipboardHelperTests: XCTestCase {
    private let device = "11111111-2222-3333-4444-555555555555"
    private func connection(scope: String = "workspace-test") -> HelperConnection { HelperConnection(server: "https://example.invalid", workspaceScope: scope, deviceId: device, deviceName: "Fixture Mac") }
    private func record(_ text: String = "**保留星号** and code: a * b") -> HelperCapture {
        HelperCapture(capturedAt: helperISODate(), plainText: text, html: nil, sourceApp: "Fixture", parts: [HelperSourcePart(mimeType: "text/plain", data: Data(text.utf8), itemIndex: 0, nativeType: "public.utf8-plain-text")], images: [], warnings: [])
    }
    private func outbox(_ identity: String? = nil) throws -> (EncryptedClipboardOutbox, URL) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("helper-test-" + UUID().uuidString, isDirectory: true)
        return (try EncryptedClipboardOutbox(directory: directory, identity: identity ?? connection().storageIdentity, keyData: Data(repeating: 12, count: 32)), directory)
    }
    private func acknowledgement(_ batch: ClipboardUploadBatch, status: String = "accepted") -> ClipboardUploadAcknowledgement {
        ClipboardUploadAcknowledgement(scope: batch.scope, deviceId: batch.deviceId, batchId: batch.batchId, outcomes: batch.captures.map { ClipboardUploadOutcome(eventId: $0.eventId, captureHash: $0.captureHash, recordId: "native:\(batch.deviceId):\($0.eventId)", status: status) })
    }
    func testWireEncodingIncludesInitialStatusAndExplicitNull() throws {
        let capture = try QueuedClipboardCapture(record: record(), deviceId: device.uppercased(), eventId: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE")
        let data = try XCTUnwrap(Data(base64Encoded: capture.recordJsonBase64))
        let fields = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(fields["status"] as? String, "pending"); XCTAssertTrue(fields["materialId"] is NSNull)
        XCTAssertEqual(fields["id"] as? String, "native:" + device + ":aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
        XCTAssertEqual(capture.captureHash, helperHash(data))
    }
    func testDurableEncryptedQueueAndStableBatchAcrossRestart() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record(), connection: connection(), preferences: HelperPreferences())
        let batch = try XCTUnwrap(box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024))
        let file = directory.appendingPathComponent(connection().storageIdentity + ".sealed")
        XCTAssertFalse(String(data: try Data(contentsOf: file), encoding: .utf8)?.contains("保留星号") == true)
        let reopened = try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 12, count: 32))
        XCTAssertEqual(try reopened.prepareBatch(connection: connection(), maxRecords: 1, maxBytes: 1), batch)
        try reopened.acknowledge(acknowledgement(batch)); XCTAssertTrue(reopened.state.records.isEmpty)
    }
    func testWrongAndPartialAckNeverDeletes() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record("one"), connection: connection(), preferences: HelperPreferences())
        try box.enqueue(record("two"), connection: connection(), preferences: HelperPreferences())
        let batch = try XCTUnwrap(box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024))
        var ack = acknowledgement(batch); ack.scope = "different"
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        ack = acknowledgement(batch); ack.outcomes.removeLast()
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        ack = acknowledgement(batch); ack.outcomes[0].recordId = "some-other-record"
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        ack = acknowledgement(batch); ack.outcomes[1] = ack.outcomes[0]
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        ack = acknowledgement(batch); ack.outcomes[0].captureHash = String(repeating: "0", count: 64)
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        ack = acknowledgement(batch, status: "failed")
        XCTAssertThrowsError(try box.acknowledge(ack)); XCTAssertEqual(box.state.records.count, 2)
        try box.acknowledge(acknowledgement(batch, status: "consumed")); XCTAssertTrue(box.state.records.isEmpty)
    }
    func testCapacityAndScopeDoNotOverwriteQueue() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        var preferences = HelperPreferences(); preferences.maxRecords = 1
        try box.enqueue(record("first"), connection: connection(), preferences: preferences)
        XCTAssertThrowsError(try box.enqueue(record("second"), connection: connection(), preferences: preferences))
        XCTAssertThrowsError(try box.prepareBatch(connection: connection(scope: "other"), maxRecords: 10, maxBytes: 1024 * 1024))
        XCTAssertEqual(box.state.records.first?.title, "first")
    }
    func testCorruptQueueKeptAndWrongKeyRejected() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record(), connection: connection(), preferences: HelperPreferences())
        let file = directory.appendingPathComponent(connection().storageIdentity + ".sealed")
        XCTAssertThrowsError(try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 13, count: 32)))
        var bytes = try Data(contentsOf: file); bytes[bytes.count - 1] ^= 1; try bytes.write(to: file)
        XCTAssertThrowsError(try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 12, count: 32)))
        XCTAssertEqual(try Data(contentsOf: file), bytes)
    }
    func testEncryptedImportMergesWithoutReplayingIds() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record(), connection: connection(), preferences: HelperPreferences())
        let backup = directory.appendingPathComponent("backup.sealed"); try box.exportEncrypted(to: backup)
        try box.importEncrypted(from: backup, maxRecords: 10, maxBytes: 1024 * 1024)
        XCTAssertEqual(box.state.records.count, 1)
        try box.enqueue(record("next"), connection: connection(), preferences: HelperPreferences())
        XCTAssertThrowsError(try box.importEncrypted(from: backup, maxRecords: 1, maxBytes: 1024 * 1024))
        XCTAssertEqual(box.state.records.count, 2)
    }
    func testExportsCannotReplaceLiveQueueOrRawSnapshot() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record("preserved"), connection: connection(), preferences: HelperPreferences())
        try box.stage(NativeClipboardSnapshot(changeCount: 1, items: [NativeClipboardItem(["public.utf8-plain-text": Data("raw".utf8)])]), maxBytes: 1024)
        let queueFile = directory.appendingPathComponent(connection().storageIdentity + ".sealed")
        let snapshotFile = directory.appendingPathComponent(connection().storageIdentity + ".snapshot.sealed")
        let preservedQueue = try Data(contentsOf: queueFile), preservedSnapshot = try Data(contentsOf: snapshotFile)
        let alias = directory.appendingPathComponent("queue-alias")
        try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: queueFile)
        for destination in [queueFile, snapshotFile, alias] {
            XCTAssertThrowsError(try box.exportEncrypted(to: destination))
            XCTAssertThrowsError(try box.exportJSON(to: destination))
            XCTAssertThrowsError(try box.exportStagedSnapshot(to: destination))
        }
        XCTAssertEqual(try Data(contentsOf: queueFile), preservedQueue)
        XCTAssertEqual(try Data(contentsOf: snapshotFile), preservedSnapshot)
        XCTAssertEqual(box.state.records.count, 1)
    }
    func testExportsProtectOtherWorkspaceAndCaseInsensitiveStoragePaths() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record("current"), connection: connection(), preferences: HelperPreferences())
        let other = connection(scope: "archived")
        let archive = try EncryptedClipboardOutbox(directory: directory, identity: other.storageIdentity, keyData: Data(repeating: 12, count: 32))
        try archive.enqueue(record("archived"), connection: other, preferences: HelperPreferences())
        let archivedFile = directory.appendingPathComponent(other.storageIdentity + ".sealed"), preserved = try Data(contentsOf: archivedFile)
        XCTAssertThrowsError(try box.exportJSON(to: archivedFile)); XCTAssertThrowsError(try box.exportEncrypted(to: archivedFile))
        XCTAssertEqual(try Data(contentsOf: archivedFile), preserved)
        let current = directory.appendingPathComponent(connection().storageIdentity + ".sealed")
        let uppercase = directory.appendingPathComponent(connection().storageIdentity.uppercased() + ".SEALED")
        XCTAssertThrowsError(try box.exportJSON(to: uppercase))
        // An archived file from outside the data folder must still protect the active store.
        XCTAssertThrowsError(try EncryptedClipboardOutbox.validateExportDestination(current, storageDirectories: [directory]))
    }
    func testEncryptedBackupWithPendingBatchUsesDecodedQueueCapacity() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        var preferences = HelperPreferences(); preferences.maxBytes = 1024 * 1024; preferences.maxRecordBytes = preferences.maxBytes
        try box.enqueue(record(String(repeating: "x", count: 250_000)), connection: connection(), preferences: preferences)
        let batch = try XCTUnwrap(box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 8 * 1024 * 1024))
        let backup = directory.appendingPathComponent("backup.sealed"); try box.exportEncrypted(to: backup)
        XCTAssertGreaterThan(try Data(contentsOf: backup).count, preferences.maxBytes * 2)
        try box.importEncrypted(from: backup, maxRecords: 10, maxBytes: preferences.maxBytes)
        XCTAssertEqual(box.state.records.count, 1); XCTAssertEqual(box.state.batch, batch)
    }
    func testDuplicateEventCannotPoisonDurableQueue() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        let event = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        try box.enqueue(record("first"), connection: connection(), preferences: HelperPreferences(), eventId: event)
        XCTAssertThrowsError(try box.enqueue(record("different"), connection: connection(), preferences: HelperPreferences(), eventId: event.uppercased()))
        XCTAssertEqual(box.state.records.count, 1)
        let reopened = try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 12, count: 32))
        let batch = try XCTUnwrap(reopened.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024))
        try reopened.acknowledge(acknowledgement(batch)); XCTAssertTrue(reopened.state.records.isEmpty)
    }
    func testImportConflictingSameEventKeepsExistingAndBackupIntact() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        let event = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        try box.enqueue(record("first"), connection: connection(), preferences: HelperPreferences(), eventId: event)
        let backup = directory.appendingPathComponent("backup.sealed"); try box.exportEncrypted(to: backup)
        let preservedBackup = try Data(contentsOf: backup)
        try box.delete(eventId: event)
        try box.enqueue(record("changed"), connection: connection(), preferences: HelperPreferences(), eventId: event)
        XCTAssertThrowsError(try box.importEncrypted(from: backup, maxRecords: 10, maxBytes: 1024 * 1024))
        XCTAssertEqual(box.state.records.first?.title, "changed"); XCTAssertEqual(try Data(contentsOf: backup), preservedBackup)
    }
    func testRawStagingSurvivesRestartAndFinishingIsIdempotent() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        let snapshot = NativeClipboardSnapshot(changeCount: 3, items: [NativeClipboardItem(["public.utf8-plain-text": Data("staged".utf8)])])
        try box.stage(snapshot, maxBytes: 1024 * 1024)
        XCTAssertThrowsError(try box.stage(snapshot, maxBytes: 1024 * 1024))
        let reopened = try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 12, count: 32))
        let restored = try XCTUnwrap(reopened.stagedSnapshot())
        XCTAssertEqual(restored.eventId, snapshot.eventId); XCTAssertEqual(restored.items[0].representations, snapshot.items[0].representations)
        try reopened.finishStagedSnapshot(record("staged"), snapshot: restored, connection: connection(), preferences: HelperPreferences())
        try reopened.finishStagedSnapshot(record("staged"), snapshot: restored, connection: connection(), preferences: HelperPreferences())
        XCTAssertFalse(reopened.hasStagedSnapshot); XCTAssertEqual(reopened.state.records.count, 1)
    }
    func testResidualStageAfterAcknowledgementNeverReencodesEvent() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        let snapshot = NativeClipboardSnapshot(changeCount: 3, items: [NativeClipboardItem(["public.utf8-plain-text": Data("staged".utf8)])])
        try box.stage(snapshot, maxBytes: 1024 * 1024)
        let file = directory.appendingPathComponent(connection().storageIdentity + ".snapshot.sealed")
        let sealedStage = try Data(contentsOf: file)
        try box.finishStagedSnapshot(record("staged"), snapshot: snapshot, connection: connection(), preferences: HelperPreferences())
        try sealedStage.write(to: file) // Simulate a failed/unflushed cleanup after the durable queue commit.
        let batch = try XCTUnwrap(box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024))
        try box.acknowledge(acknowledgement(batch))
        let reopened = try EncryptedClipboardOutbox(directory: directory, identity: connection().storageIdentity, keyData: Data(repeating: 12, count: 32))
        XCTAssertEqual(reopened.state.lastCommittedStagingEventId, snapshot.eventId)
        let restored = try XCTUnwrap(reopened.stagedSnapshot())
        try reopened.finishStagedSnapshot(record("different conversion result"), snapshot: restored, connection: connection(), preferences: HelperPreferences())
        XCTAssertTrue(reopened.state.records.isEmpty); XCTAssertFalse(reopened.hasStagedSnapshot)
    }
    func testFailureBackoffPreservesExactBatch() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record(), connection: connection(), preferences: HelperPreferences())
        let batch = try box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024)
        try box.markFailure("offline", retryable: true); XCTAssertNotNil(box.state.retryAfter)
        try box.retryNow(); XCTAssertNil(box.state.retryAfter); XCTAssertEqual(box.state.batch, batch)
        try box.markFailure("revoked", retryable: false); XCTAssertNil(box.state.retryAfter); XCTAssertEqual(box.state.records.count, 1)
    }
    @MainActor func testNamedPasteboardUsesImmutableSnapshotAndPreservesTypes() throws {
        let board = NSPasteboard(name: .init("helper-fixture-" + UUID().uuidString)); defer { board.releaseGlobally() }
        let item = NSPasteboardItem(); item.setString("first **value**", forType: .string); item.setData(Data("<b>first value</b>".utf8), forType: .html)
        board.clearContents(); board.writeObjects([item])
        let snapshot = try XCTUnwrap(NativePasteboardReader.snapshot(explicit: true, preferences: HelperPreferences(), board: board, application: nil))
        board.clearContents(); board.setString("new copy", forType: .string)
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(snapshot, preferences: HelperPreferences()))
        XCTAssertEqual(converted.plainText, "first **value**")
        let original = try XCTUnwrap(converted.sourceArtifact.parts.first(where: { $0.nativeType == "public.html" }))
        XCTAssertEqual(original.itemIndex, 0); XCTAssertEqual(Data(base64Encoded: original.dataBase64), Data("<b>first value</b>".utf8))
        XCTAssertTrue(converted.sourceArtifact.parts.contains(where: { $0.role == "derived" && $0.mimeType == "text/html" }))
    }
    @MainActor func testCopyChangesWhileReaderRunsAreTransient() throws {
        let board = NSPasteboard(name: .init("helper-fixture-" + UUID().uuidString)); defer { board.releaseGlobally() }
        let item = NSPasteboardItem(); let provider = ChangingFixturePasteboardProvider(board)
        item.setDataProvider(provider, forTypes: [.string]); board.clearContents(); board.writeObjects([item])
        XCTAssertThrowsError(try NativePasteboardReader.snapshot(explicit: true, preferences: HelperPreferences(), board: board, application: nil)) { error in
            guard let failure = error as? ClipboardHelperError, case .clipboardChanged = failure else { return XCTFail("Changes must be a typed transient error") }
        }
    }
    @MainActor func testConcealedNamedPasteboardIsSkipped() throws {
        let board = NSPasteboard(name: .init("helper-fixture-" + UUID().uuidString)); defer { board.releaseGlobally() }
        let item = NSPasteboardItem(); item.setString("private", forType: .string); item.setData(Data(), forType: .init("org.nspasteboard.ConcealedType"))
        board.clearContents(); board.writeObjects([item])
        XCTAssertNil(try NativePasteboardReader.snapshot(explicit: true, preferences: HelperPreferences(), board: board, application: nil))
    }
    func testRichTextRawBytesAndCodeStarsArePreserved() throws {
        let rtf = Data("{\\rtf1\\ansi literal **star** and a * b}".utf8)
        let snapshot = NativeClipboardSnapshot(changeCount: 1, items: [NativeClipboardItem(["public.rtf": rtf])])
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(snapshot, preferences: HelperPreferences()))
        XCTAssertTrue(converted.plainText.contains("a * b")); XCTAssertNotNil(converted.html)
        XCTAssertEqual(Data(base64Encoded: converted.sourceArtifact.parts[0].dataBase64), rtf)
        XCTAssertEqual(converted.sourceArtifact.parts[0].sha256, helperHash(rtf))
    }
    func testUnreadablePreferredImageFallsBackWithinSameItem() throws {
        let bitmap = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1, pixelsHigh: 1, bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false, isPlanar: false, colorSpaceName: .calibratedRGB, bytesPerRow: 3, bitsPerPixel: 24))
        bitmap.setColor(.red, atX: 0, y: 0)
        let jpeg = try XCTUnwrap(bitmap.representation(using: .jpeg, properties: [:]))
        let item = NativeClipboardItem(["public.png": Data("broken PNG".utf8), "public.jpeg": jpeg])
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(NativeClipboardSnapshot(changeCount: 1, items: [item, NativeClipboardItem(["public.jpeg": jpeg])]), preferences: HelperPreferences()))
        XCTAssertEqual(converted.images.count, 2)
        XCTAssertEqual(converted.images.map(\.mimeType), ["image/jpeg", "image/jpeg"])
        XCTAssertEqual(converted.sourceArtifact.parts.filter { $0.role == "original" }.count, 3)
    }
    func testMixedNativeDerivedHTMLRetainsEachItemIndex() throws {
        let rtf = Data("{\\rtf1\\ansi RTF second}".utf8)
        let items = [NativeClipboardItem(["public.html": Data("<h1>HTML first</h1>".utf8)]), NativeClipboardItem(["public.utf8-plain-text": Data("plain middle".utf8)]), NativeClipboardItem(["public.rtf": rtf])]
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(NativeClipboardSnapshot(changeCount: 1, items: items), preferences: HelperPreferences()))
        let derived = converted.sourceArtifact.parts.filter { $0.role == "derived" && $0.mimeType == "text/html" }
        XCTAssertEqual(derived.map(\.itemIndex), [0, 2])
        guard derived.count == 2 else { return }
        XCTAssertTrue(String(data: try XCTUnwrap(Data(base64Encoded: derived[1].dataBase64)), encoding: .utf8)?.contains("RTF second") == true)
        XCTAssertEqual(converted.plainText, "plain middle\n\nRTF second")
        XCTAssertEqual(converted.sourceArtifact.parts.filter { $0.role == "original" }.map(\.itemIndex), [0, 1, 2])
    }
    func testSourceItemOrderAndSecretFiltering() throws {
        let items = [NativeClipboardItem(["public.utf8-plain-text": Data("one".utf8)]), NativeClipboardItem(["public.utf8-plain-text": Data("two".utf8)])]
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(NativeClipboardSnapshot(changeCount: 1, items: items), preferences: HelperPreferences()))
        XCTAssertEqual(converted.plainText, "one\n\ntwo"); XCTAssertEqual(converted.sourceArtifact.parts.map(\.itemIndex), [0, 1])
        let secret = NativeClipboardSnapshot(changeCount: 1, items: [NativeClipboardItem(["public.utf8-plain-text": Data("mysecretcode".utf8)])])
        XCTAssertNil(try NativeClipboardConversion.convert(secret, preferences: HelperPreferences(), protectedSecrets: ["mysecretcode"]))
        var preferences = HelperPreferences(); preferences.includeText = false
        XCTAssertNil(try NativeClipboardConversion.convert(secret, preferences: preferences))
    }
    func testConfigurationBoundsAndSecureURLs() throws {
        var preferences = HelperPreferences(); preferences.maxBytes = 512 * 1048576; preferences.pollSeconds = 0.001; preferences.maxImagePixels = Int.max; preferences.clamp()
        XCTAssertEqual(preferences.maxBytes, 32 * 1048576); XCTAssertEqual(preferences.pollSeconds, 0.5); XCTAssertEqual(preferences.maxImagePixels, 40_000_000)
        XCTAssertEqual(try normalizedHelperServer("https://EXAMPLE.invalid/path/").absoluteString, "https://example.invalid/path")
        XCTAssertNoThrow(try normalizedHelperServer("http://localhost:3000"))
        for url in ["http://example.invalid", "https://user:pass@example.invalid", "https://example.invalid?token=secret", "file:///tmp/x"] { XCTAssertThrowsError(try normalizedHelperServer(url)) }
    }
    func testServerFractionalDateExpiryIsParsed() {
        XCTAssertNotNil(helperParseDate("2026-10-11T00:00:00.123Z"))
        XCTAssertNotNil(helperParseDate("2026-10-11T00:00:00Z"))
        XCTAssertNil(helperParseDate("invalid"))
    }
    func testTokenCannotMoveWorkspace() throws {
        var credential = HelperCredential(server: "https://example.invalid", claim: HelperPairClaim(pairingId: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE", pairingCode: "CODE", deviceId: device.uppercased(), refreshToken: "fixture", agentVersion: "test"))
        let bytes = Data("{\"protocolVersion\":1,\"scope\":\"one\",\"accessToken\":\"access\",\"accessExpiresAt\":\"2026-10-11T00:00:00Z\",\"refreshExpiresAt\":\"2027-10-11T00:00:00Z\",\"limits\":{}}".utf8)
        try credential.accept(helperDecoder().decode(HelperTokenResponse.self, from: bytes))
        var response = try helperDecoder().decode(HelperTokenResponse.self, from: bytes); response.scope = "other"
        XCTAssertThrowsError(try credential.accept(response)); XCTAssertEqual(credential.scope, "one")
    }
    func testRTFDAttachmentPreviewKeepsContainerBytes() throws {
        let bitmap = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1, pixelsHigh: 1, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .calibratedRGB, bytesPerRow: 4, bitsPerPixel: 32))
        bitmap.setColor(.red, atX: 0, y: 0)
        let png = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
        let attachment = NSTextAttachment(); attachment.fileWrapper = FileWrapper(regularFileWithContents: png); attachment.fileWrapper?.preferredFilename = "fixture.png"
        let attributed = NSMutableAttributedString(string: "Attachment: "); attributed.append(NSAttributedString(attachment: attachment))
        let rtfd = try attributed.data(from: NSRange(location: 0, length: attributed.length), documentAttributes: [.documentType: NSAttributedString.DocumentType.rtfd])
        let converted = try XCTUnwrap(NativeClipboardConversion.convert(NativeClipboardSnapshot(changeCount: 1, items: [NativeClipboardItem(["com.apple.flat-rtfd": rtfd])]), preferences: HelperPreferences()))
        XCTAssertTrue(converted.html?.contains("data:image/png;base64,") == true)
        XCTAssertEqual(Data(base64Encoded: converted.sourceArtifact.parts[0].dataBase64), rtfd)
    }
    private static func requestBody(_ request: URLRequest) throws -> Data {
        if let body = request.httpBody { return body }
        let stream = try XCTUnwrap(request.httpBodyStream); stream.open(); defer { stream.close() }
        var bytes = Data(); var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count == 0 { return bytes }
            guard count > 0 else { throw URLError(.badServerResponse) }
            bytes.append(contentsOf: buffer.prefix(count))
        }
    }
    func testBoundedUpdateTransferRejectsDeclaredAndStreamedOverflow() async throws {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [HelperFixtureURLProtocol.self]
        defer { HelperFixtureURLProtocol.handler = nil }
        let url = try XCTUnwrap(URL(string: "https://example.invalid/update"))
        HelperFixtureURLProtocol.handler = { _ in (200, ["Content-Length": "1000"], Data(repeating: 1, count: 4)) }
        do { _ = try await BoundedUpdateTransfer.fetch(url, maximumBytes: 32, configuration: config); XCTFail("Declared size must reject") } catch { XCTAssertTrue(error is ClipboardHelperError) }
        HelperFixtureURLProtocol.handler = { _ in (200, [:], Data(repeating: 1, count: 64)) }
        do { _ = try await BoundedUpdateTransfer.fetch(url, maximumBytes: 32, configuration: config); XCTFail("Unknown-length stream must reject") } catch { XCTAssertTrue(error is ClipboardHelperError) }
        HelperFixtureURLProtocol.handler = { _ in (200, [:], Data(repeating: 2, count: 32)) }
        let file = try await BoundedUpdateTransfer.fetch(url, maximumBytes: 32, configuration: config)
        defer { try? FileManager.default.removeItem(at: file) }
        XCTAssertEqual(try Data(contentsOf: file).count, 32)
    }
    func testTransportUsesConfiguredPrefixAndScopedHeader() async throws {
        let configuration = URLSessionConfiguration.ephemeral; configuration.protocolClasses = [HelperFixtureURLProtocol.self]
        let session = URLSession(configuration: configuration); defer { session.invalidateAndCancel(); HelperFixtureURLProtocol.handler = nil }
        let transport = try ClipboardHelperTransport(server: "https://example.invalid/prefix", session: session)
        let batch = ClipboardUploadBatch(deviceId: device, scope: "workspace-test", batchId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", captures: [])
        HelperFixtureURLProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/prefix/api/append_clipboard_captures")
            XCTAssertEqual(request.value(forHTTPHeaderField: "x-clipboard-token"), "token-fixture")
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            let payload = try helperDecoder().decode(ClipboardUploadBatch.self, from: Self.requestBody(request))
            XCTAssertEqual(payload, batch)
            return (200, [:], try helperEncoder().encode(ClipboardUploadAcknowledgement(scope: batch.scope, deviceId: batch.deviceId, batchId: batch.batchId, outcomes: [])))
        }
        let result = try await transport.append(batch, accessToken: "token-fixture")
        XCTAssertEqual(result.batchId, batch.batchId)
        HelperFixtureURLProtocol.handler = { _ in (429, ["Retry-After": "17"], Data("{\"code\":\"CLIPBOARD_COLLECTOR_RATE_LIMITED\",\"error\":\"稍后重试\"}".utf8)) }
        do { _ = try await transport.append(batch, accessToken: "token-fixture"); XCTFail("Should reject HTTP error") }
        catch let failure as HelperHTTPError { XCTAssertTrue(failure.retryable); XCTAssertEqual(failure.retryAfter, 17); XCTAssertEqual(failure.code, "CLIPBOARD_COLLECTOR_RATE_LIMITED") }
        HelperFixtureURLProtocol.handler = { _ in (200, ["Content-Length": "3000000"], Data("{}".utf8)) }
        do { _ = try await transport.append(batch, accessToken: "token-fixture"); XCTFail("Should reject declared oversized ACK") }
        catch { XCTAssertTrue(error is ClipboardHelperError) }
        HelperFixtureURLProtocol.handler = { _ in (200, [:], Data("invalid JSON".utf8)) }
        do { _ = try await transport.append(batch, accessToken: "token-fixture"); XCTFail("Should reject malformed ACK") }
        catch { XCTAssertTrue(error is ClipboardHelperError) }
    }
    func testUnicodeTitleAndApplicationLabelsRespectWireBounds() throws {
        let original = String(repeating: "👨‍👩‍👧‍👦", count: 180)
        let capture = HelperCapture(capturedAt: helperISODate(), plainText: original, html: nil, sourceApp: String(repeating: "来源👨‍👩‍👧‍👦", count: 100), parts: [HelperSourcePart(mimeType: "text/plain", data: Data(original.utf8))], images: [], warnings: [])
        XCTAssertLessThanOrEqual(capture.title.utf16.count, 180)
        XCTAssertLessThanOrEqual(capture.sourceLabel.utf16.count, 200)
        XCTAssertLessThanOrEqual(capture.sourceApp?.utf16.count ?? 0, 240)
        XCTAssertFalse(capture.title.contains("\u{fffd}")); XCTAssertEqual(capture.plainText, original)
        XCTAssertEqual(Data(base64Encoded: capture.sourceArtifact.parts[0].dataBase64), Data(original.utf8))
        // A single oversized grapheme must not exceed a protocol label or erase its full body.
        let combining = "a" + String(repeating: "\u{0301}", count: 1100)
        let large = record(combining)
        XCTAssertFalse(large.title.isEmpty); XCTAssertLessThanOrEqual(large.title.utf16.count, 180)
        XCTAssertEqual(large.plainText, combining)
    }
    func testExportSwiftProtocolFixture() throws {
        let (box, directory) = try outbox(); defer { try? FileManager.default.removeItem(at: directory) }
        try box.enqueue(record("Swift encoder fixture **format**"), connection: connection(), preferences: HelperPreferences())
        let unicode = String(repeating: "👨‍👩‍👧‍👦", count: 180)
        let labeled = HelperCapture(capturedAt: helperISODate(), plainText: unicode, html: nil, sourceApp: String(repeating: "来源👨‍👩‍👧‍👦", count: 100), parts: [HelperSourcePart(mimeType: "text/plain", data: Data(unicode.utf8))], images: [], warnings: [])
        try box.enqueue(labeled, connection: connection(), preferences: HelperPreferences())
        let batch = try XCTUnwrap(box.prepareBatch(connection: connection(), maxRecords: 10, maxBytes: 1024 * 1024))
        let path = ProcessInfo.processInfo.environment["CLIPBOARD_HELPER_FIXTURE_PATH"] ?? "/tmp/shicai-helper-wire.json"
        try helperEncoder().encode(batch).write(to: URL(fileURLWithPath: path), options: .atomic)
    }
}

private final class HelperFixtureURLProtocol: URLProtocol {
    static var handler: ((URLRequest) throws -> (Int, [String: String], Data))?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            guard let handler = Self.handler else { throw URLError(.badServerResponse) }
            let (status, headers, bytes) = try handler(request)
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: bytes); client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}

private final class ChangingFixturePasteboardProvider: NSObject, NSPasteboardItemDataProvider {
    private let board: NSPasteboard
    init(_ board: NSPasteboard) { self.board = board }
    func pasteboard(_ pasteboard: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
        item.setString("old value", forType: type)
        board.clearContents(); board.setString("new value", forType: .string)
    }
}