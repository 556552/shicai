import Foundation
import XCTest
@testable import ShicaiAppleUI

@MainActor
final class GenerationPresentationMediaTests: XCTestCase {
    func testThirteenthCardAndFifthAssetLoadOnlyWhenRequested() async throws {
        var detailRequests: [Int] = []
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            loadAssets: { id in
                detailRequests.append(id)
                return (1...5).map { self.asset(itemID: id, index: $0) }
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data(path.utf8)
            }
        )

        XCTAssertTrue(detailRequests.isEmpty)
        var lastAssets: [MaterialAsset] = []
        for id in 1...13 { lastAssets = try await media.assets(for: item(id)) }
        XCTAssertEqual(detailRequests, Array(1...13))
        XCTAssertEqual(lastAssets.map(\.id), [1301, 1302, 1303, 1304, 1305])
        XCTAssertTrue(imageRequests.isEmpty, "加载卡片详情不应下载离屏图片")

        let fifth = try await media.data(for: lastAssets[4])
        XCTAssertEqual(fifth, Data("/thumb/13/5.png".utf8))
        XCTAssertEqual(imageRequests, ["/thumb/13/5.png"])
        let fifthAgain = try await media.data(for: lastAssets[4])
        XCTAssertEqual(fifthAgain, fifth)
        XCTAssertEqual(imageRequests.count, 1)
    }

    func testPresentationImagesPreferOriginalAndFallBackToThumbnail() async throws {
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { path in
                imageRequests.append(path)
                if path == "/image/1/1.png" { return Data(path.utf8) }
                throw BackendClientError.invalidResponse
            }
        )

        let source = asset(itemID: 1, index: 1)
        let original = try await media.data(for: source, variant: .presentation)
        XCTAssertEqual(original, Data("/image/1/1.png".utf8))
        XCTAssertEqual(imageRequests, ["/image/1/1.png"])

        let fallbackMedia = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { path in
                imageRequests.append(path)
                if path == "/thumb/1/1.png" { return Data(path.utf8) }
                throw BackendClientError.invalidResponse
            }
        )
        let fallback = try await fallbackMedia.data(for: source, variant: .presentation)
        XCTAssertEqual(fallback, Data("/thumb/1/1.png".utf8))
        XCTAssertEqual(imageRequests, ["/image/1/1.png", "/image/1/1.png", "/thumb/1/1.png"])
    }

    func testCacheLimitsEvictOlderEntriesWithoutHidingTheirContent() async throws {
        var detailRequests: [Int] = []
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            maximumCachedItems: 2,
            maximumCachedImageBytes: 6,
            loadAssets: { id in
                detailRequests.append(id)
                return [self.asset(itemID: id, index: 1)]
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data([1, 2, 3, 4])
            }
        )
        for id in [1, 2, 1, 3, 2] { _ = try await media.assets(for: item(id)) }
        XCTAssertEqual(detailRequests, [1, 2, 3, 2])
        for id in [1, 2, 1] { _ = try await media.data(for: asset(itemID: id, index: 1)) }
        XCTAssertEqual(imageRequests, ["/thumb/1/1.png", "/thumb/2/1.png", "/thumb/1/1.png"])
    }

    func testInvalidationRejectsLateDetailsAndDoesNotCacheThem() async throws {
        let started = expectation(description: "详情请求已开始")
        var response: CheckedContinuation<[MaterialAsset], Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return [self.asset(itemID: 13, index: 5)]
            },
            loadResource: { _ in Data() }
        )
        let pending = Task { try await media.assets(for: item(13)) }
        await fulfillment(of: [started], timeout: 1)
        media.invalidate()
        response?.resume(returning: [asset(itemID: 13, index: 1)])
        do {
            _ = try await pending.value
            XCTFail("换结果后不能返回旧详情")
        } catch is CancellationError { }
        let refreshed = try await media.assets(for: item(13))
        XCTAssertEqual(refreshed.map(\.id), [1305])
        XCTAssertEqual(requests, 2)
    }

    func testInvalidationRejectsLateImagesAndDoesNotCacheThem() async throws {
        let started = expectation(description: "图片请求已开始")
        var response: CheckedContinuation<Data, Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return Data([2])
            }
        )
        let pending = Task { try await media.data(for: asset(itemID: 13, index: 5)) }
        await fulfillment(of: [started], timeout: 1)
        media.invalidate()
        response?.resume(returning: Data([1]))
        do {
            _ = try await pending.value
            XCTFail("换连接或结果后不能返回旧图片")
        } catch is CancellationError { }
        let refreshed = try await media.data(for: asset(itemID: 13, index: 5))
        XCTAssertEqual(refreshed, Data([2]))
        XCTAssertEqual(requests, 2)
    }

    func testCancelledViewDoesNotCacheAnUncancellableLateResponse() async throws {
        let started = expectation(description: "图片请求已开始")
        var response: CheckedContinuation<Data, Never>?
        var requests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in [] },
            loadResource: { _ in
                requests += 1
                if requests == 1 {
                    return await withCheckedContinuation {
                        response = $0
                        started.fulfill()
                    }
                }
                return Data([2])
            }
        )
        let pending = Task { try await media.data(for: asset(itemID: 1, index: 1)) }
        await fulfillment(of: [started], timeout: 1)
        pending.cancel()
        response?.resume(returning: Data([1]))
        do {
            _ = try await pending.value
            XCTFail("视图离开后不能返回已取消请求的图片")
        } catch is CancellationError { }
        let refreshed = try await media.data(for: asset(itemID: 1, index: 1))
        XCTAssertEqual(refreshed, Data([2]))
        XCTAssertEqual(requests, 2)
    }

    func testTextSkipsRequestsAndMissingThumbnailUsesOriginalPath() async throws {
        var imageRequests: [String] = []
        let media = GenerationPresentationMedia(
            maximumCachedImageBytes: 1,
            loadAssets: { _ in
                XCTFail("纯文本不应请求媒体详情")
                return []
            },
            loadResource: { path in
                imageRequests.append(path)
                return Data([1, 2])
            }
        )
        let textAssets = try await media.assets(for: MaterialItem(.object([
            "id": .number(1), "itemType": .string("text"), "assetCount": .number(0),
        ])))
        XCTAssertTrue(textAssets.isEmpty)
        let original = MaterialAsset(.object(["id": .number(1), "url": .string("/original.png")]))
        _ = try await media.data(for: original)
        _ = try await media.data(for: original)
        XCTAssertEqual(imageRequests, ["/original.png", "/original.png"], "超过缓存预算的图片仍应展示，但不驻留缓存")
    }

    func testRetryRefetchesEmptyDetailsAndReplacesInvalidImageData() async throws {
        var detailRequests = 0
        var imageRequests = 0
        let media = GenerationPresentationMedia(
            loadAssets: { _ in
                detailRequests += 1
                return detailRequests == 1 ? [] : [self.asset(itemID: 1, index: 1)]
            },
            loadResource: { _ in
                imageRequests += 1
                return Data([UInt8(imageRequests)])
            }
        )
        let initial = try await media.assets(for: item(1))
        let retried = try await media.assets(for: item(1))
        XCTAssertTrue(initial.isEmpty)
        XCTAssertEqual(retried.count, 1)
        _ = try await media.data(for: retried[0])
        let reloaded = try await media.data(for: retried[0], reload: true)
        let cached = try await media.data(for: retried[0])
        XCTAssertEqual(reloaded, Data([2]))
        XCTAssertEqual(cached, reloaded)
        XCTAssertEqual(imageRequests, 2)
    }

    private func item(_ id: Int) -> MaterialItem {
        MaterialItem(.object([
            "id": .number(Double(id)), "itemType": .string("gallery"), "assetCount": .number(5),
        ]))
    }

    private func asset(itemID: Int, index: Int) -> MaterialAsset {
        MaterialAsset(.object([
            "id": .number(Double(itemID * 100 + index)), "itemId": .number(Double(itemID)),
            "thumbnailUrl": .string("/thumb/\(itemID)/\(index).png"),
            "url": .string("/image/\(itemID)/\(index).png"),
        ]))
    }
}