import Foundation
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import ShicaiAppleUI

final class NativePreparationTests: XCTestCase {
    @MainActor func testPreparationLeavesMainThreadAndPropagatesCancellation() async throws {
        let ranOnMain = try await prepareInBackground { Thread.isMainThread }
        XCTAssertFalse(ranOnMain)
        let task = Task { try await prepareInBackground { Thread.sleep(forTimeInterval: 0.02); return 1 } }
        task.cancel()
        do { _ = try await task.value; XCTFail("已取消的准备不得发布结果") }
        catch { XCTAssertTrue(error is CancellationError) }
    }

    func testFeedbackPrioritizationMatchesLegacyDateSortWithTiesAndMissingSelection() {
        let events: [JSONValue] = (0..<200).map { index in
            .object(["id": .string("event-\(index)"), "loopId": .string("loop-\(index)"),
                "context": .string("work"), "createdAt": .string("2026-10-\(String(format: "%02d", index % 28 + 1))T00:00:00.000Z"),
                "meta": .object(["training": .bool(true), "trainingStage": .string("signal")])])
        }
        let records = AppleFeedbackState(.object(["events": .array(events)])).records
        XCTAssertEqual(records.count, 200)
        for selected in [nil, "missing"] + stride(from: 0, to: 200, by: 7).map({ Optional("loop-\($0)") }) {
            let legacy = selected.map { selected in records.sorted {
                if ($0.id == selected) != ($1.id == selected) { return $0.id == selected }
                return (feedbackDate($0.createdAt) ?? .distantPast) > (feedbackDate($1.createdAt) ?? .distantPast)
            } } ?? records
            XCTAssertEqual(feedbackRecordsPrioritizing(records, selectedID: selected).map(\.id), legacy.map(\.id))
        }
        let legacyExperiment = records.sorted { (feedbackDate($0.createdAt) ?? .distantPast) < (feedbackDate($1.createdAt) ?? .distantPast) }
        let preparedExperiment = records.sorted { ($0.createdAtTimestamp ?? 0) < ($1.createdAtTimestamp ?? 0) }
        XCTAssertEqual(preparedExperiment.map(\.id), legacyExperiment.map(\.id))
    }

    func testLocalThumbnailIsBoundedReusedAndRejectsInvalidData() async throws {
        let context = try XCTUnwrap(CGContext(data: nil, width: 1200, height: 800, bitsPerComponent: 8,
            bytesPerRow: 4800, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(gray: 0.5, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: 1200, height: 800))
        let bytes = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(bytes, UTType.png.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        let cache = LocalImageThumbnailCache()
        let first = try await cache.thumbnail(data: bytes as Data, maximumPixelSize: 192)
        let second = try await cache.thumbnail(data: bytes as Data, maximumPixelSize: 192)
        XCTAssertEqual(first.width, 192); XCTAssertEqual(first.height, 128)
        XCTAssertTrue(first === second, "同图普通重绘不得再次解码")
        let larger = try await cache.thumbnail(data: bytes as Data, maximumPixelSize: 384)
        XCTAssertEqual(larger.width, 384)
        do { _ = try await cache.thumbnail(data: Data([1, 2]), maximumPixelSize: 192); XCTFail("损坏图片必须失败") }
        catch { XCTAssertTrue(error is BackendClientError) }
    }

    func testStagedAssetPageKeepsPagingMetadataAndOriginalFallback() {
        let page = ImportStagedAssetPage(.object(["nextOffset": .number(1), "assets": .array([.object([
            "assetIndex": .number(3), "fileName": .string("中文.png"), "dataUrl": .string("data:image/png;base64,AQID"),
            "variant": .string("thumbnail"), "fileSize": .number(3),
        ])])]))
        XCTAssertEqual(page.nextOffset, 1)
        XCTAssertEqual(page.assets.first?.data, Data([1, 2, 3]))
        XCTAssertEqual(page.assets.first?.assetIndex, 3)
        XCTAssertEqual(page.assets.first?.variant, "thumbnail")
        let legacy = ImportStagedAsset(.object(["dataUrl": .string("data:image/png;base64,AQID")]))
        XCTAssertEqual(legacy.variant, "original")
        XCTAssertNil(ImportStagedAssetPage(.object(["nextOffset": .null])).nextOffset)
    }

    func testBackgroundEncodingAndFolderPlanPreserveBytesAndPaths() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("native-preparation-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory.appendingPathComponent("空目录"), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        for name in ["README.md", "a#?%.txt", "中文.txt"] { try Data(name.utf8).write(to: directory.appendingPathComponent(name)) }
        let original = try LibraryFolderDraft(directory: directory)
        let prepared = try await prepareInBackground { try LibraryFolderDraft(directory: directory) }
        XCTAssertEqual(prepared.files.map(\.relativePath), original.files.map(\.relativePath))
        XCTAssertEqual(prepared.directories, original.directories)
        XCTAssertEqual(prepared.preferredMainPath, original.preferredMainPath)
        let archive: JSONValue = .object(["text": .string("中文👩🏽‍💻"), "images": .string(Data((0..<255).map(UInt8.init)).base64EncodedString())])
        let encode: @Sendable () throws -> Data = {
            let encoder = JSONEncoder(); encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            return try encoder.encode(archive)
        }
        let background = try await prepareInBackground(encode)
        XCTAssertEqual(background, try encode())
    }

    func testNativeHotPathsKeepBackgroundAndBoundedContracts() throws {
        let root = ProcessInfo.processInfo.environment["SHICAI_PERFORMANCE_SOURCE_ROOT"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        func source(_ name: String) throws -> String { try String(contentsOf: root.appendingPathComponent("Sources/ShicaiAppleUI/\(name).swift"), encoding: .utf8) }
        let view = try source("FeedbackAppleView")
        XCTAssertFalse(view.contains("feedbackDate($0.createdAt)"))
        XCTAssertTrue(view.contains("let records = orderedRecords"))
        let store = try source("WorkspaceStore")
        XCTAssertTrue(store.contains("\"limit\": .number(1)"))
        XCTAssertTrue(store.contains("prepareInBackground { ImportStagedAssetPage(result) }"))
        XCTAssertFalse(store.contains(".array(images.map(imageUploadPayload))"))
        let folder = try source("LibraryFilesSheet")
        XCTAssertTrue(folder.contains("try await prepareInBackground {\n                    try LibraryFolderDraft"))
        XCTAssertFalse(folder.contains("let bytes = try ordered.reduce"))
        XCTAssertFalse(try source("AppleWorkspaceView").contains("platformImage(data:"))
        XCTAssertFalse(try source("ImageImportView").contains("platformImage(data:"))
        XCTAssertTrue(try source("ImageImportView").contains("page = result; previewRevision = UUID()"))
        XCTAssertFalse(try source("FeedbackWatchBridge").contains("changedLoopIDs.forEach"))
    }
}